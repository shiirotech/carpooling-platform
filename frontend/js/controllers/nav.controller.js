(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .controller('NavController', [
            '$scope',
            '$http',
            '$location',
            'AuthService',
            'ToastService',
            function ($scope, $http, $location, AuthService, ToastService) {
                $scope.mobileMenuOpen = false;

                $scope.toggleMenu = function () {
                    $scope.mobileMenuOpen = !$scope.mobileMenuOpen;
                };

                $scope.closeMenu = function () {
                    $scope.mobileMenuOpen = false;
                };

                $scope.isLoggedIn = function () {
                    return AuthService.isLoggedIn();
                };

                $scope.currentUser = function () {
                    return AuthService.getUser();
                };

                $scope.hasRole = function (role) {
                    return AuthService.hasRole(role);
                };

                $scope.isActive = function (path) {
                    return $location.path() === path;
                };

                $scope.toast = function () {
                    return ToastService.get();
                };

                $scope.dismissToast = function () {
                    ToastService.clear();
                };

                $scope.logout = function () {
                    $scope.closeMenu();
                    $http.post('/api/auth/logout')
                        .finally(function () {
                            AuthService.clearSession();
                            ToastService.success('Logged out successfully.');
                            $location.path('/login');
                        });
                };
            }
        ]);
})();