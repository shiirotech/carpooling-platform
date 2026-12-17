(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .factory('AuthService', ['$window', function ($window) {
            var TOKEN_KEY = 'carpooling_token';
            var USER_KEY = 'carpooling_user';

            function loadUser() {
                try {
                    var raw = $window.localStorage.getItem(USER_KEY);
                    return raw ? JSON.parse(raw) : null;
                } catch (e) {
                    return null;
                }
            }

            var token = $window.localStorage.getItem(TOKEN_KEY) || null;
            var user = loadUser();

            function setSession(newToken, newUser) {
                token = newToken;
                user = newUser;
                $window.localStorage.setItem(TOKEN_KEY, newToken);
                $window.localStorage.setItem(USER_KEY, JSON.stringify(newUser));
            }

            function updateUser(updatedUser) {
                user = updatedUser;
                $window.localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
            }

            function clearSession() {
                token = null;
                user = null;
                $window.localStorage.removeItem(TOKEN_KEY);
                $window.localStorage.removeItem(USER_KEY);
            }

            function isLoggedIn() {
                return Boolean(token && user);
            }

            function hasRole(role) {
                if (!user || !user.roles) {
                    return false;
                }
                var userRoles = user.roles.split(',').map(function (r) {
                    return r.trim();
                });
                return userRoles.indexOf(role) !== -1;
            }

            function hasAnyRole(allowedRoles) {
                if (!allowedRoles || allowedRoles.length === 0) {
                    return true;
                }
                return allowedRoles.some(hasRole);
            }

            return {
                setSession: setSession,
                updateUser: updateUser,
                clearSession: clearSession,
                getToken: function () {
                    return token;
                },
                getUser: function () {
                    return user;
                },
                isLoggedIn: isLoggedIn,
                hasRole: hasRole,
                hasAnyRole: hasAnyRole
            };
        }]);
})();