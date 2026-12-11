<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Validator;

class BulkUpdateUserCommissionRuleRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return Gate::allows('user_commission_rules.edit');
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        $rules = [
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['integer', 'distinct', 'exists:user_commission_rules,id'],
            'update_participant_role' => ['boolean'],
            'update_macroscopy' => ['boolean'],
            'update_microscopy' => ['boolean'],
            'update_collaborator' => ['boolean'],
            'update_positive_cytology' => ['boolean'],
        ];

        if ($this->boolean('update_participant_role')) {
            $rules['participant_role'] = ['required', 'in:pathologist,collaborator,both'];
        }

        if ($this->boolean('update_macroscopy')) {
            $rules['macroscopy_commission_enabled'] = ['required', 'boolean'];
            $rules['macroscopy_calculation_type'] = ['required_if:macroscopy_commission_enabled,true', 'nullable', 'in:none,fixed,percentage,mixed'];
            $rules['macroscopy_commission_value'] = ['nullable', 'numeric', 'min:0'];
            $rules['macroscopy_percentage'] = ['nullable', 'numeric', 'min:0', 'max:100'];
            $rules['macroscopy_split_among_pathologists'] = ['boolean'];
        }

        if ($this->boolean('update_microscopy')) {
            $rules['microscopy_commission_enabled'] = ['required', 'boolean'];
            $rules['microscopy_calculation_type'] = ['required_if:microscopy_commission_enabled,true', 'nullable', 'in:none,fixed,percentage,mixed'];
            $rules['microscopy_commission_value'] = ['nullable', 'numeric', 'min:0'];
            $rules['microscopy_percentage'] = ['nullable', 'numeric', 'min:0', 'max:100'];
            $rules['microscopy_split_among_pathologists'] = ['boolean'];
        }

        if ($this->boolean('update_collaborator')) {
            $rules['collaborator_commission_enabled'] = ['required', 'boolean'];
            $rules['collaborator_calculation_type'] = ['required_if:collaborator_commission_enabled,true', 'nullable', 'in:none,fixed,percentage,mixed'];
            $rules['collaborator_fixed_amount'] = ['nullable', 'numeric', 'min:0'];
            $rules['collaborator_percentage'] = ['nullable', 'numeric', 'min:0', 'max:100'];
        }

        if ($this->boolean('update_positive_cytology')) {
            $rules['applies_on_positive_cytology_only'] = ['boolean'];
            $rules['positive_cytology_pathologist_pct'] = ['nullable', 'numeric', 'min:0', 'max:100'];
            $rules['positive_cytology_collaborator_pct'] = ['nullable', 'numeric', 'min:0', 'max:100'];
            $rules['positive_cytology_split'] = ['boolean'];
        }

        return $rules;
    }

    /**
     * Get the "after" validation callables for the request.
     *
     * @return array<int, callable(Validator): void>
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                $hasSelection = $this->boolean('update_participant_role')
                    || $this->boolean('update_macroscopy')
                    || $this->boolean('update_microscopy')
                    || $this->boolean('update_collaborator')
                    || $this->boolean('update_positive_cytology');

                if (! $hasSelection) {
                    $validator->errors()->add(
                        'sections',
                        'Debe seleccionar al menos una sección para actualizar.'
                    );
                }
            },
        ];
    }
}
