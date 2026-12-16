<?php

use App\Http\Middleware\EncryptCookies;
use App\Http\Middleware\EnsureCustomerPortalActive;
use App\Http\Middleware\HandleAppearance;
use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\RestrictPortalSubdomain;
use Illuminate\Cookie\Middleware\EncryptCookies as BaseEncryptCookies;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        channels: __DIR__.'/../routes/channels.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->trustProxies(at: '*');

        $middleware->replace(BaseEncryptCookies::class, EncryptCookies::class);

        $middleware->web(
            prepend: [
                RestrictPortalSubdomain::class,
            ],
            append: [
                HandleAppearance::class,
                HandleInertiaRequests::class,
                AddLinkHeadersForPreloadedAssets::class,
            ],
        );

        $middleware->validateCsrfTokens(except: [
            'api/collaboration',
        ]);

        $middleware->redirectGuestsTo(function ($request) {
            if ($request->is('portal*')) {
                return route('customer-portal.login');
            }

            return route('login');
        });

        $middleware->alias([
            'customer.active' => EnsureCustomerPortalActive::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->render(function (HttpExceptionInterface $e, $request) {
            $status = $e->getStatusCode();
            if (in_array($status, [403, 404])) {
                return inertia('errors/'.$status)
                    ->toResponse($request)
                    ->setStatusCode($status);
            }
        });
    })->create();
