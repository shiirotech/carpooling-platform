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
                    templateUrl: 'views/rides.html',
                    controller: 'RidesController'
                })
                .when('/rides/:id', {
                    templateUrl: 'views/ride-detail.html',
                    controller: 'RideDetailController'
                })
                .when('/bookings', {
                    templateUrl: 'views/my-bookings.html',
                    controller: 'BookingsController',
                    allowedRoles: ['Passenger']
                })
                .when('/vehicles', {
                    templateUrl: 'views/vehicles.html',
                    controller: 'VehiclesController',
                    allowedRoles: ['Driver']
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

    var ALLOWED_CONTROL_KEYS = [
        'Backspace', 'Delete', 'Tab', 'Escape', 'Enter',
        'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'
    ];

    // Restrict price inputs to non-negative numbers with at most one '.', 1 decimal digit and optional max length
    app.directive('priceInput', function () {
        return {
            restrict: 'A',
            require: 'ngModel',
            link: function (_scope, element, attrs, ngModelCtrl) {
                var maxLen = parseInt(attrs.priceMaxLength, 10) || 0;
                var hasDot = false;
                var keepDotOnNextInput = false;

                var origRender = ngModelCtrl.$render;
                ngModelCtrl.$render = function () {
                    origRender();
                    hasDot = element[0].value.indexOf('.') !== -1;
                };

                element.on('keydown', function (event) {
                    if (event.ctrlKey || event.metaKey || event.altKey) {
                        return;
                    }
                    if (ALLOWED_CONTROL_KEYS.indexOf(event.key) !== -1) {
                        if (event.key === 'Backspace' || event.key === 'Delete') {
                            // If deleting the decimal digit from, for example, "5.3", "5." still keeps the dot
                            var hadDecimalDigit = /\.\d$/.test(element[0].value);
                            keepDotOnNextInput = hadDecimalDigit;
                            hasDot = hadDecimalDigit;
                        }
                        return;
                    }
                    if (/^[0-9]$/.test(event.key)) {
                        keepDotOnNextInput = false;
                        return;
                    }
                    if (event.key === '.') {
                        var currentVal = element[0].value;
                        var atMaxLen = maxLen > 0 && currentVal.length >= maxLen;
                        if (!hasDot && currentVal.indexOf('.') === -1 && !atMaxLen) {
                            hasDot = true;
                            keepDotOnNextInput = true;
                            return;
                        }
                    }
                    event.preventDefault();
                });

                element.on('input', function () {
                    var raw = element[0].value;
                    if (!raw) {
                        if (!keepDotOnNextInput) {
                            hasDot = false;
                        }
                        keepDotOnNextInput = false;
                        return;
                    }

                    var clamped = raw.replace(/(\.\d)\d+/, '$1');
                    if (maxLen > 0 && clamped.length > maxLen) {
                        clamped = clamped.slice(0, maxLen);
                        if (clamped.charAt(clamped.length - 1) === '.') {
                            clamped = clamped.slice(0, -1);
                        }
                    }

                    hasDot = keepDotOnNextInput || clamped.indexOf('.') !== -1;
                    keepDotOnNextInput = false;

                    if (clamped !== raw) {
                        element[0].value = clamped;
                        _scope.$applyAsync(function () {
                            ngModelCtrl.$setViewValue(clamped);
                        });
                    }
                });
            }
        };
    });

    // Restrict seat inputs to positive whole numbers: digits only, no leading 0, max 2 digits (1..99)
    app.directive('seatInput', function () {
        return {
            restrict: 'A',
            require: 'ngModel',
            link: function (_scope, element, _attrs, ngModelCtrl) {
                var hasSelection = false;

                element.on('select', function () {
                    hasSelection = true;
                });

                element.on('mousedown blur', function () {
                    hasSelection = false;
                });

                element.on('keydown', function (event) {
                    if (event.ctrlKey || event.metaKey || event.altKey) {
                        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                            hasSelection = true;
                        }
                        return;
                    }
                    if (ALLOWED_CONTROL_KEYS.indexOf(event.key) !== -1) {
                        hasSelection = false;
                        return;
                    }
                    if (/^[0-9]$/.test(event.key)) {
                        var currentVal = element[0].value;
                        if (event.key === '0' && (currentVal === '' || hasSelection)) {
                            event.preventDefault();
                            return;
                        }
                        if (!hasSelection && currentVal.length >= 2) {
                            event.preventDefault();
                            return;
                        }
                        hasSelection = false;
                        return;
                    }
                    event.preventDefault();
                });

                // Sanitize pasted values before AngularJS min/max validators run (prevents warning flicker)
                ngModelCtrl.$parsers.unshift(function (viewValue) {
                    if (viewValue === undefined || viewValue === null || viewValue === '') {
                        return viewValue;
                    }
                    var str = String(viewValue);
                    var cleaned = str.replace(/\D/g, '').replace(/^0+/, '').slice(0, 2);
                    if (cleaned !== str) {
                        element[0].value = cleaned;
                        ngModelCtrl.$viewValue = cleaned;
                    }
                    return cleaned;
                });
            }
        };
    });

    // Restrict license plate inputs to letters, digits, spaces, and hyphens
    app.directive('plateInput', function () {
        return {
            restrict: 'A',
            require: 'ngModel',
            link: function (_scope, element, _attrs, ngModelCtrl) {
                element.on('keydown', function (event) {
                    if (event.ctrlKey || event.metaKey || event.altKey) {
                        return;
                    }
                    if (ALLOWED_CONTROL_KEYS.indexOf(event.key) !== -1) {
                        return;
                    }
                    if (/^[A-Za-z0-9 -]$/.test(event.key)) {
                        return;
                    }
                    event.preventDefault();
                });

                ngModelCtrl.$parsers.unshift(function (viewValue) {
                    if (typeof viewValue !== 'string') {
                        return viewValue;
                    }
                    var cleaned = viewValue.replace(/[^A-Za-z0-9 -]/g, '');
                    if (cleaned !== viewValue) {
                        element[0].value = cleaned;
                        ngModelCtrl.$viewValue = cleaned;
                    }
                    return cleaned;
                });
            }
        };
    });

    // Format singular/plural nouns cleanly based on count (for example, "1 seat" vs "3 seats")
    app.filter('pluralize', function () {
        return function (count, singular, plural) {
            return count === 1 ? singular : (plural || singular + 's');
        };
    });
})();