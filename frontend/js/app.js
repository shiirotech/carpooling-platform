(function () {
    'use strict';

    var app = angular.module('carpoolingApp', ['ngRoute']);

    // Attach JWT token to every /api/ request and handle expired/revoked sessions
    app.factory('authInterceptor', [
        '$q',
        '$location',
        'AuthService',
        'ToastService',
        function ($q, $location, AuthService, ToastService) {
            return {
                request: function (config) {
                    var token = AuthService.getToken();
                    if (token && config.url && config.url.indexOf('/api/') === 0) {
                        config.headers = config.headers || {};
                        config.headers.Authorization = 'Bearer ' + token;
                    }
                    return config;
                },
                responseError: function (rejection) {
                    var url = (rejection.config && rejection.config.url) || '';
                    var isApiCall = url.indexOf('/api/') === 0;
                    var isAuthEndpoint = url === '/api/auth/login' || url === '/api/auth/logout';
                    var errorMsg = (rejection.data && rejection.data.error) || '';
                    var isPasswordCheckError =
                        url === '/api/users/profile/password' &&
                        errorMsg === 'Incorrect current password';

                    var isInvalidSession =
                        rejection.status === 401 ||
                        (rejection.status === 403 && errorMsg === 'Invalid or expired token');

                    if (
                        isApiCall &&
                        !isAuthEndpoint &&
                        !isPasswordCheckError &&
                        isInvalidSession &&
                        AuthService.isLoggedIn()
                    ) {
                        AuthService.clearSession();
                        ToastService.warning(errorMsg || 'Your session has expired. Please log in again.');
                        $location.path('/login');
                    }

                    return $q.reject(rejection);
                }
            };
        }
    ]);

    app.config([
        '$routeProvider',
        '$httpProvider',
        function ($routeProvider, $httpProvider) {
            $httpProvider.interceptors.push('authInterceptor');

            $routeProvider
                .when('/rides', {
                    templateUrl: 'views/rides.html'
                })
                .when('/login', {
                    templateUrl: 'views/login.html',
                    controller: 'AuthController',
                    guestOnly: true
                })
                .when('/register', {
                    templateUrl: 'views/register.html',
                    controller: 'AuthController',
                    guestOnly: true
                })
                .when('/profile', {
                    templateUrl: 'views/profile.html',
                    controller: 'ProfileController',
                    requiresAuth: true
                })
                .otherwise({
                    redirectTo: '/rides'
                });
        }
    ]);

    // Protect routes based on authentication state and user roles
    app.run([
        '$rootScope',
        '$location',
        'AuthService',
        'ToastService',
        function ($rootScope, $location, AuthService, ToastService) {
            $rootScope.$on('$routeChangeStart', function (event, next) {
                if (!next || !next.$$route) {
                    return;
                }

                var route = next.$$route;
                var loggedIn = AuthService.isLoggedIn();

                if (route.guestOnly && loggedIn) {
                    event.preventDefault();
                    $location.path('/rides');
                    return;
                }

                if ((route.requiresAuth || route.allowedRoles) && !loggedIn) {
                    event.preventDefault();
                    ToastService.warning('Please log in to access this page.');
                    $location.path('/login');
                    return;
                }

                if (route.allowedRoles && !AuthService.hasAnyRole(route.allowedRoles)) {
                    event.preventDefault();
                    ToastService.error('You do not have permission to access this page.');
                    $location.path('/rides');
                }
            });
        }
    ]);
})();