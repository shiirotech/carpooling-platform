(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .controller('ProfileController', [
            '$scope',
            '$http',
            '$location',
            'AuthService',
            'ToastService',
            function ($scope, $http, $location, AuthService, ToastService) {
                $scope.loading = true;
                $scope.originalName = '';
                $scope.originalEmail = '';
                $scope.userRoles = '';

                $scope.profileData = {
                    name: '',
                    email: ''
                };

                $scope.passwordData = {
                    oldPassword: '',
                    newPassword: '',
                    confirmPassword: ''
                };

                $scope.profileError = null;
                $scope.passwordError = null;
                $scope.savingProfile = false;
                $scope.savingPassword = false;

                function formatError(err, fallback) {
                    if (err.data && Array.isArray(err.data.details) && err.data.details.length > 0) {
                        return err.data.details.map(function (d) {
                            return d.message;
                        }).join(' ');
                    }
                    return (err.data && err.data.error) || fallback;
                }

                function loadProfile() {
                    $scope.loading = true;
                    $http.get('/api/users/profile')
                        .then(function (response) {
                            var user = response.data;
                            $scope.profileData.name = user.name;
                            $scope.profileData.email = user.email;
                            $scope.originalName = user.name;
                            $scope.originalEmail = user.email;
                            $scope.userRoles = user.roles;
                            AuthService.updateUser(user);
                        })
                        .catch(function (err) {
                            $scope.profileError = formatError(err, 'Failed to load profile.');
                        })
                        .finally(function () {
                            $scope.loading = false;
                        });
                }

                $scope.updateProfile = function (form) {
                    $scope.profileError = null;
                    if (form.$invalid) {
                        form.$setSubmitted();
                        return;
                    }

                    var trimmedName = ($scope.profileData.name || '').trim();
                    var normalizedEmail = ($scope.profileData.email || '').trim().toLowerCase();
                    var nameChanged = trimmedName !== $scope.originalName;
                    var emailChanged = normalizedEmail !== $scope.originalEmail;

                    if (!nameChanged && !emailChanged) {
                        return;
                    }

                    $scope.savingProfile = true;
                    $http.put('/api/users/profile/update', {
                        name: trimmedName,
                        email: normalizedEmail
                    })
                        .then(function () {
                            if (emailChanged) {
                                AuthService.clearSession();
                                ToastService.warning('Email updated. Please log in again with your new email.');
                                $location.path('/login');
                                return;
                            }

                            $scope.originalName = trimmedName;
                            $scope.originalEmail = normalizedEmail;
                            var current = AuthService.getUser();
                            AuthService.updateUser({
                                id: current.id,
                                name: trimmedName,
                                email: normalizedEmail,
                                roles: current.roles
                            });
                            ToastService.success('Profile updated successfully.');
                        })
                        .catch(function (err) {
                            $scope.profileError = formatError(err, 'Failed to update profile.');
                        })
                        .finally(function () {
                            $scope.savingProfile = false;
                        });
                };

                $scope.changePassword = function (form) {
                    $scope.passwordError = null;
                    if (
                        form.$invalid ||
                        $scope.passwordData.newPassword === $scope.passwordData.oldPassword ||
                        $scope.passwordData.newPassword !== $scope.passwordData.confirmPassword
                    ) {
                        form.$setSubmitted();
                        return;
                    }

                    $scope.savingPassword = true;
                    $http.put('/api/users/profile/password', {
                        oldPassword: $scope.passwordData.oldPassword,
                        newPassword: $scope.passwordData.newPassword
                    })
                        .then(function () {
                            AuthService.clearSession();
                            ToastService.warning('Password updated. Please log in with your new password.');
                            $location.path('/login');
                        })
                        .catch(function (err) {
                            $scope.passwordError = formatError(err, 'Failed to update password.');
                        })
                        .finally(function () {
                            $scope.savingPassword = false;
                        });
                };

                loadProfile();
            }
        ]);
})();