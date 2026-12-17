(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .controller('AuthController', [
            '$scope',
            '$http',
            '$location',
            'AuthService',
            'ToastService',
            function ($scope, $http, $location, AuthService, ToastService) {
                $scope.loginData = {
                    email: '',
                    password: ''
                };

                $scope.registerData = {
                    name: '',
                    email: '',
                    password: '',
                    confirmPassword: '',
                    roles: 'Passenger'
                };

                $scope.roleOptions = [
                    { value: 'Passenger', label: 'Passenger' },
                    { value: 'Driver', label: 'Driver' },
                    { value: 'Driver,Passenger', label: 'Driver & Passenger' }
                ];

                $scope.error = null;
                $scope.submitting = false;

                function formatError(err, fallback) {
                    if (err.data && Array.isArray(err.data.details) && err.data.details.length > 0) {
                        return err.data.details.map(function (d) {
                            return d.message;
                        }).join(' ');
                    }
                    return (err.data && err.data.error) || fallback;
                }

                $scope.login = function (form) {
                    $scope.error = null;
                    if (form.$invalid) {
                        form.$setSubmitted();
                        return;
                    }

                    $scope.submitting = true;
                    $http.post('/api/auth/login', {
                        email: $scope.loginData.email,
                        password: $scope.loginData.password
                    })
                        .then(function (response) {
                            AuthService.setSession(response.data.token, response.data.user);
                            ToastService.success('Welcome back, ' + response.data.user.name + '!');
                            $location.path('/rides');
                        })
                        .catch(function (err) {
                            $scope.error = formatError(err, 'Login failed. Please try again.');
                        })
                        .finally(function () {
                            $scope.submitting = false;
                        });
                };

                $scope.register = function (form) {
                    $scope.error = null;
                    if (
                        form.$invalid ||
                        $scope.registerData.password !== $scope.registerData.confirmPassword
                    ) {
                        form.$setSubmitted();
                        return;
                    }

                    $scope.submitting = true;
                    $http.post('/api/auth/register', {
                        name: $scope.registerData.name,
                        email: $scope.registerData.email,
                        password: $scope.registerData.password,
                        roles: $scope.registerData.roles
                    })
                        .then(function () {
                            ToastService.success('Registration successful! Please log in.');
                            $location.path('/login');
                        })
                        .catch(function (err) {
                            $scope.error = formatError(err, 'Registration failed. Please try again.');
                        })
                        .finally(function () {
                            $scope.submitting = false;
                        });
                };
            }
        ]);
})();