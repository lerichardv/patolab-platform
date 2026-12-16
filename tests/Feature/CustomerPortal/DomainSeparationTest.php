<?php

use App\Http\Middleware\RestrictPortalSubdomain;
use Illuminate\Http\Request;
use Illuminate\Routing\RouteCollection;

it('allows both admin and portal routes on the local host when not in production', function () {
    $this->get('/')->assertOk();
    $this->get('/login')->assertOk();
    $this->get(route('customer-portal.login'))->assertOk();
});

it('skips RestrictPortalSubdomain middleware when not in production', function () {
    config()->set('app.portal_domain', 'clientes.pathos.support');

    $middleware = new RestrictPortalSubdomain;
    $request = Request::create('https://clientes.pathos.support/login', 'GET');

    $response = $middleware->handle($request, fn () => response('ok'));

    expect($response->getStatusCode())->toBe(200)
        ->and($response->getContent())->toBe('ok');
});

it('restricts non-portal paths on the portal subdomain in production', function (string $path, bool $shouldRedirect) {
    $originalEnv = app()->environment();
    app()->detectEnvironment(fn () => 'production');
    config()->set('app.portal_domain', 'clientes.pathos.support');

    try {
        $middleware = new RestrictPortalSubdomain;
        $request = Request::create('https://clientes.pathos.support'.$path, 'GET');

        $response = $middleware->handle($request, fn () => response('ok'));

        if ($shouldRedirect) {
            expect($response->isRedirect(route('customer-portal.login')))->toBeTrue();
        } else {
            expect($response->getStatusCode())->toBe(200)
                ->and($response->getContent())->toBe('ok');
        }
    } finally {
        app()->detectEnvironment(fn () => $originalEnv);
    }
})->with([
    'root path' => ['/', true],
    'admin login' => ['/login', true],
    'health check' => ['/up', true],
    'unknown path' => ['/dashboard', true],
    'portal root' => ['/portal', false],
    'portal login' => ['/portal/login', false],
    'sanctum csrf' => ['/sanctum/csrf-cookie', false],
    'broadcasting auth' => ['/broadcasting/auth', false],
]);

it('does not redirect admin domain requests in RestrictPortalSubdomain in production', function () {
    $originalEnv = app()->environment();
    app()->detectEnvironment(fn () => 'production');
    config()->set('app.portal_domain', 'clientes.pathos.support');

    try {
        $middleware = new RestrictPortalSubdomain;
        $request = Request::create('https://pathos.support/login', 'GET');

        $response = $middleware->handle($request, fn () => response('ok'));

        expect($response->getStatusCode())->toBe(200)
            ->and($response->getContent())->toBe('ok');
    } finally {
        app()->detectEnvironment(fn () => $originalEnv);
    }
});

it('separates portal and admin routes by domain in production', function () {
    $originalEnv = app()->environment();
    $originalRoutes = app('router')->getRoutes();

    app()->detectEnvironment(fn () => 'production');
    config()->set('app.portal_domain', 'clientes.pathos.support');
    config()->set('app.admin_domain', 'pathos.support');

    try {
        app('router')->setRoutes(new RouteCollection);
        require base_path('routes/web.php');
        app('router')->getRoutes()->refreshNameLookups();
        app('router')->getRoutes()->refreshActionLookups();

        $portalLoginUrl = route('customer-portal.login');
        expect($portalLoginUrl)
            ->toContain('clientes.pathos.support')
            ->toEndWith('/portal/login');

        // Portal root redirects to portal login
        $this->get('https://clientes.pathos.support/')
            ->assertRedirect('https://clientes.pathos.support/portal/login');

        // Portal login renders on portal domain
        $this->get('https://clientes.pathos.support/portal/login')
            ->assertOk();

        // Non-portal path on portal domain redirects to portal login
        $this->get('https://clientes.pathos.support/dashboard')
            ->assertRedirect('https://clientes.pathos.support/portal/login');

        // Accidental /portal/* visit on admin domain forwards to portal domain
        $this->get('https://pathos.support/portal/dashboard?tab=1')
            ->assertRedirect('https://clientes.pathos.support/portal/dashboard?tab=1');

        // Admin routes are bound to the admin domain
        expect(app('router')->getRoutes()->getByName('home')?->domain())->toBe('pathos.support');
        $this->get('https://pathos.support/maintenance')
            ->assertOk();
    } finally {
        app()->detectEnvironment(fn () => $originalEnv);
        app('router')->setRoutes($originalRoutes);
        $originalRoutes->refreshNameLookups();
        $originalRoutes->refreshActionLookups();
    }
});
