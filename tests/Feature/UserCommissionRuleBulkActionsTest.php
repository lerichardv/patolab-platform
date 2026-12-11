<?php

use App\Models\AuditLog;
use App\Models\Permission;
use App\Models\Role;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Models\UserCommissionRule;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

function makeCommissionRuleTestUser(array $permissionSlugs): User
{
    $role = Role::create([
        'name' => 'Role '.uniqid(),
        'slug' => 'role_'.uniqid(),
    ]);

    $permissionIds = [];
    foreach ($permissionSlugs as $slug) {
        $permission = Permission::firstOrCreate(
            ['slug' => $slug],
            ['name' => $slug]
        );
        $permissionIds[] = $permission->id;
    }

    $role->permissions()->sync($permissionIds);

    return User::factory()->create([
        'role_id' => $role->id,
        'active' => true,
    ]);
}

function makeCommissionRuleRecord(User $owner, array $overrides = []): UserCommissionRule
{
    $type = SpecimenType::create([
        'name' => 'Biopsia '.uniqid(),
        'active' => true,
    ]);

    $exam = SpecimenTypeExamination::create([
        'specimen_type' => $type->id,
        'name' => 'Examen '.uniqid(),
        'code' => 'EX'.random_int(100, 999),
        'price' => 1000.00,
        'active' => true,
    ]);

    return UserCommissionRule::create(array_merge([
        'user_id' => $owner->id,
        'participant_role' => 'pathologist',
        'specimen_type_id' => $type->id,
        'specimen_type_examination_id' => $exam->id,
        'macroscopy_commission_enabled' => true,
        'macroscopy_calculation_type' => 'fixed',
        'macroscopy_commission_value' => 50.00,
        'macroscopy_percentage' => 0.00,
        'macroscopy_split_among_pathologists' => false,
        'microscopy_commission_enabled' => true,
        'microscopy_calculation_type' => 'percentage',
        'microscopy_commission_value' => 0.00,
        'microscopy_percentage' => 15.00,
        'microscopy_split_among_pathologists' => true,
        'collaborator_commission_enabled' => false,
        'collaborator_calculation_type' => null,
        'collaborator_fixed_amount' => 0.00,
        'collaborator_percentage' => 0.00,
        'applies_on_positive_cytology_only' => false,
        'positive_cytology_pathologist_pct' => null,
        'positive_cytology_collaborator_pct' => null,
        'positive_cytology_split' => true,
    ], $overrides));
}

test('authorized user can bulk update only selected sections while preserving unchecked sections and unselected rules', function () {
    $actor = makeCommissionRuleTestUser(['user_commission_rules.edit']);
    $ownerA = User::factory()->create(['active' => true]);
    $ownerB = User::factory()->create(['active' => true]);

    $ruleA = makeCommissionRuleRecord($ownerA, [
        'participant_role' => 'pathologist',
        'macroscopy_commission_value' => 80.00,
        'microscopy_percentage' => 10.00,
    ]);
    $ruleB = makeCommissionRuleRecord($ownerB, [
        'participant_role' => 'both',
        'macroscopy_commission_value' => 120.00,
        'microscopy_percentage' => 20.00,
    ]);
    $untouchedRule = makeCommissionRuleRecord($ownerA, [
        'participant_role' => 'pathologist',
        'macroscopy_commission_value' => 60.00,
        'microscopy_percentage' => 12.50,
    ]);

    $response = $this->actingAs($actor)->put(route('user-commission-rules.bulk-update'), [
        'ids' => [$ruleA->id, $ruleB->id],
        'update_participant_role' => false,
        'update_macroscopy' => false,
        'update_microscopy' => true,
        'microscopy_commission_enabled' => true,
        'microscopy_calculation_type' => 'mixed',
        'microscopy_commission_value' => 45.5,
        'microscopy_percentage' => 18.25,
        'microscopy_split_among_pathologists' => false,
        'update_collaborator' => false,
        'update_positive_cytology' => false,
    ]);

    $response->assertRedirect();
    $response->assertSessionHasNoErrors();

    $ruleA->refresh();
    $ruleB->refresh();
    $untouchedRule->refresh();

    // Identity fields and unchecked sections remain intact
    expect($ruleA->user_id)->toBe($ownerA->id)
        ->and($ruleA->participant_role)->toBe('pathologist')
        ->and((float) $ruleA->macroscopy_commission_value)->toBe(80.0)
        ->and($ruleA->microscopy_commission_enabled)->toBeTrue()
        ->and($ruleA->microscopy_calculation_type)->toBe('mixed')
        ->and((float) $ruleA->microscopy_commission_value)->toBe(45.5)
        ->and((float) $ruleA->microscopy_percentage)->toBe(18.25)
        ->and($ruleA->microscopy_split_among_pathologists)->toBeFalse();

    expect($ruleB->user_id)->toBe($ownerB->id)
        ->and($ruleB->participant_role)->toBe('both')
        ->and((float) $ruleB->macroscopy_commission_value)->toBe(120.0)
        ->and($ruleB->microscopy_calculation_type)->toBe('mixed')
        ->and((float) $ruleB->microscopy_commission_value)->toBe(45.5)
        ->and((float) $ruleB->microscopy_percentage)->toBe(18.25)
        ->and($ruleB->microscopy_split_among_pathologists)->toBeFalse();

    // Unselected rule is completely untouched
    expect($untouchedRule->microscopy_calculation_type)->toBe('percentage')
        ->and((float) $untouchedRule->microscopy_percentage)->toBe(12.5);
});

test('bulk update normalizes all sections and records audit logs', function () {
    $actor = makeCommissionRuleTestUser(['user_commission_rules.edit']);
    $owner = User::factory()->create(['active' => true]);

    $rule1 = makeCommissionRuleRecord($owner);
    $rule2 = makeCommissionRuleRecord($owner);

    $response = $this->actingAs($actor)->put(route('user-commission-rules.bulk-update'), [
        'ids' => [$rule1->id, $rule2->id],
        'update_participant_role' => true,
        'participant_role' => 'both',
        'update_macroscopy' => true,
        'macroscopy_commission_enabled' => false,
        'macroscopy_calculation_type' => 'fixed',
        'macroscopy_commission_value' => 999,
        'macroscopy_percentage' => 50,
        'macroscopy_split_among_pathologists' => false,
        'update_microscopy' => true,
        'microscopy_commission_enabled' => true,
        'microscopy_calculation_type' => 'percentage',
        'microscopy_commission_value' => 100,
        'microscopy_percentage' => 25.5,
        'microscopy_split_among_pathologists' => true,
        'update_collaborator' => true,
        'collaborator_commission_enabled' => true,
        'collaborator_calculation_type' => 'fixed',
        'collaborator_fixed_amount' => 35.00,
        'collaborator_percentage' => 10,
        'update_positive_cytology' => true,
        'applies_on_positive_cytology_only' => true,
        'positive_cytology_pathologist_pct' => 12.5,
        'positive_cytology_collaborator_pct' => 5.25,
        'positive_cytology_split' => false,
    ]);

    $response->assertRedirect();
    $response->assertSessionHasNoErrors();

    foreach ([$rule1->fresh(), $rule2->fresh()] as $updated) {
        expect($updated->participant_role)->toBe('both')
            ->and($updated->macroscopy_commission_enabled)->toBeFalse()
            ->and($updated->macroscopy_calculation_type)->toBeNull()
            ->and((float) $updated->macroscopy_commission_value)->toBe(0.0)
            ->and((float) $updated->macroscopy_percentage)->toBe(0.0)
            ->and($updated->microscopy_commission_enabled)->toBeTrue()
            ->and($updated->microscopy_calculation_type)->toBe('percentage')
            ->and((float) $updated->microscopy_commission_value)->toBe(0.0)
            ->and((float) $updated->microscopy_percentage)->toBe(25.5)
            ->and($updated->collaborator_commission_enabled)->toBeTrue()
            ->and($updated->collaborator_calculation_type)->toBe('fixed')
            ->and((float) $updated->collaborator_fixed_amount)->toBe(35.0)
            ->and((float) $updated->collaborator_percentage)->toBe(0.0)
            ->and($updated->applies_on_positive_cytology_only)->toBeTrue()
            ->and((float) $updated->positive_cytology_pathologist_pct)->toBe(12.5)
            ->and((float) $updated->positive_cytology_collaborator_pct)->toBe(5.25)
            ->and($updated->positive_cytology_split)->toBeFalse();
    }

    expect(
        AuditLog::where('table', 'user_commission_rules')
            ->where('action', 'update')
            ->whereIn('row_id', [$rule1->id, $rule2->id])
            ->exists()
    )->toBeTrue();
});

test('bulk update fails validation when no sections or no ids are selected', function () {
    $actor = makeCommissionRuleTestUser(['user_commission_rules.edit']);
    $owner = User::factory()->create(['active' => true]);
    $rule = makeCommissionRuleRecord($owner);

    $this->actingAs($actor)
        ->put(route('user-commission-rules.bulk-update'), [
            'ids' => [$rule->id],
            'update_participant_role' => false,
            'update_macroscopy' => false,
            'update_microscopy' => false,
            'update_collaborator' => false,
            'update_positive_cytology' => false,
        ])
        ->assertSessionHasErrors('sections');

    $this->actingAs($actor)
        ->put(route('user-commission-rules.bulk-update'), [
            'ids' => [],
            'update_participant_role' => true,
            'participant_role' => 'pathologist',
        ])
        ->assertSessionHasErrors('ids');
});

test('unauthorized user cannot bulk update commission rules', function () {
    $actor = makeCommissionRuleTestUser(['user_commission_rules.view']);
    $owner = User::factory()->create(['active' => true]);
    $rule = makeCommissionRuleRecord($owner);

    $this->actingAs($actor)
        ->put(route('user-commission-rules.bulk-update'), [
            'ids' => [$rule->id],
            'update_participant_role' => true,
            'participant_role' => 'collaborator',
        ])
        ->assertForbidden();

    expect($rule->fresh()->participant_role)->toBe('pathologist');
});

test('authorized user can bulk delete selected commission rules and audit logs are created', function () {
    $actor = makeCommissionRuleTestUser(['user_commission_rules.delete']);
    $owner = User::factory()->create(['active' => true]);

    $ruleA = makeCommissionRuleRecord($owner);
    $ruleB = makeCommissionRuleRecord($owner);
    $keepRule = makeCommissionRuleRecord($owner);

    $response = $this->actingAs($actor)->delete(route('user-commission-rules.bulk-delete'), [
        'ids' => [$ruleA->id, $ruleB->id],
    ]);

    $response->assertRedirect();
    $response->assertSessionHasNoErrors();

    $this->assertModelMissing($ruleA);
    $this->assertModelMissing($ruleB);
    $this->assertModelExists($keepRule);

    expect(
        AuditLog::where('table', 'user_commission_rules')
            ->where('action', 'delete')
            ->whereIn('row_id', [$ruleA->id, $ruleB->id])
            ->count()
    )->toBe(2);
});

test('unauthorized user cannot bulk delete commission rules and empty ids fail validation', function () {
    $viewer = makeCommissionRuleTestUser(['user_commission_rules.view']);
    $deleter = makeCommissionRuleTestUser(['user_commission_rules.delete']);
    $owner = User::factory()->create(['active' => true]);
    $rule = makeCommissionRuleRecord($owner);

    $this->actingAs($viewer)
        ->delete(route('user-commission-rules.bulk-delete'), [
            'ids' => [$rule->id],
        ])
        ->assertForbidden();

    $this->assertModelExists($rule);

    $this->actingAs($deleter)
        ->delete(route('user-commission-rules.bulk-delete'), [
            'ids' => [],
        ])
        ->assertSessionHasErrors('ids');
});
