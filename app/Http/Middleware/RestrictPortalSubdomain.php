<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RestrictPortalSubdomain
{
    /**
     * Restrict the portal subdomain in production to portal-only paths.
     *
     * @param  Closure(Request): (Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        $portalDomain = config('app.portal_domain');

        if (! app()->isProduction() || blank($portalDomain)) {
            return $next($request);
        }

        if ($request->getHost() === $portalDomain) {
            if (
                ! $request->is('portal') &&
                ! $request->is('portal/*') &&
                ! $request->is('sanctum/csrf-cookie') &&
                ! $request->is('broadcasting/auth')
            ) {
                return redirect()->route('customer-portal.login');
            }
        }

        return $next($request);
    }
}
