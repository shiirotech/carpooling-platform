(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .controller('VehiclesController', [
            '$scope',
            '$http',
            '$window',
            'ToastService',
            function ($scope, $http, $window, ToastService) {
                $scope.vehicles = [];
                $scope.loading = true;
                $scope.error = null;

                $scope.formOpen = false;
                $scope.editingVehicle = null;
                $scope.vehicleData = {
                    make: '',
                    model: '',
                    plate_number: '',
                    seats: 4
                };
                $scope.formError = null;
                $scope.saving = false;
                $scope.deletingId = null;

                function formatError(err, fallback) {
                    if (err.data && Array.isArray(err.data.details) && err.data.details.length > 0) {
                        return err.data.details.map(function (d) {
                            return d.message;
                        }).join(' ');
                    }
                    return (err.data && err.data.error) || fallback;
                }

                function loadVehicles() {
                    $scope.loading = true;
                    $scope.error = null;

                    $http.get('/api/vehicles')
                        .then(function (response) {
                            $scope.vehicles = response.data || [];
                        })
                        .catch(function (err) {
                            $scope.vehicles = [];
                            $scope.error = formatError(err, 'Failed to load your vehicles.');
                        })
                        .finally(function () {
                            $scope.loading = false;
                        });
                }

                $scope.openAddForm = function () {
                    $scope.editingVehicle = null;
                    $scope.vehicleData = {
                        make: '',
                        model: '',
                        plate_number: '',
                        seats: 4
                    };
                    $scope.formError = null;
                    $scope.formOpen = true;
                };

                $scope.openEditForm = function (vehicle) {
                    $scope.editingVehicle = vehicle;
                    $scope.vehicleData = {
                        make: vehicle.make,
                        model: vehicle.model,
                        plate_number: vehicle.plate_number,
                        seats: vehicle.seats
                    };
                    $scope.formError = null;
                    $scope.formOpen = true;
                };

                $scope.cancelForm = function () {
                    $scope.formOpen = false;
                    $scope.editingVehicle = null;
                    $scope.formError = null;
                };

                $scope.saveVehicle = function (form) {
                    $scope.formError = null;
                    if (form.$invalid) {
                        form.$setSubmitted();
                        return;
                    }

                    var payload = {
                        make: ($scope.vehicleData.make || '').trim(),
                        model: ($scope.vehicleData.model || '').trim(),
                        plate_number: ($scope.vehicleData.plate_number || '').trim().toUpperCase(),
                        seats: Number($scope.vehicleData.seats)
                    };

                    if ($scope.editingVehicle) {
                        var unchanged =
                            payload.make === $scope.editingVehicle.make &&
                            payload.model === $scope.editingVehicle.model &&
                            payload.plate_number === $scope.editingVehicle.plate_number &&
                            payload.seats === $scope.editingVehicle.seats;

                        if (unchanged) {
                            $scope.cancelForm();
                            return;
                        }

                        $scope.saving = true;
                        $http.put('/api/vehicles/' + $scope.editingVehicle.id, payload)
                            .then(function () {
                                ToastService.success('Vehicle updated successfully.');
                                $scope.cancelForm();
                                loadVehicles();
                            })
                            .catch(function (err) {
                                $scope.formError = formatError(err, 'Failed to update vehicle.');
                            })
                            .finally(function () {
                                $scope.saving = false;
                            });
                        return;
                    }

                    $scope.saving = true;
                    $http.post('/api/vehicles', payload)
                        .then(function () {
                            ToastService.success('Vehicle added successfully.');
                            $scope.cancelForm();
                            loadVehicles();
                        })
                        .catch(function (err) {
                            $scope.formError = formatError(err, 'Failed to add vehicle.');
                        })
                        .finally(function () {
                            $scope.saving = false;
                        });
                };

                $scope.deleteVehicle = function (vehicle) {
                    var label = vehicle.make + ' ' + vehicle.model + ' (' + vehicle.plate_number + ')';
                    if (!$window.confirm('Are you sure you want to delete ' + label + '?')) {
                        return;
                    }

                    $scope.deletingId = vehicle.id;
                    $http.delete('/api/vehicles/' + vehicle.id)
                        .then(function () {
                            if ($scope.editingVehicle && $scope.editingVehicle.id === vehicle.id) {
                                $scope.cancelForm();
                            }
                            ToastService.success('Vehicle deleted successfully.');
                            loadVehicles();
                        })
                        .catch(function (err) {
                            ToastService.error(formatError(err, 'Failed to delete vehicle.'));
                        })
                        .finally(function () {
                            $scope.deletingId = null;
                        });
                };

                loadVehicles();
            }
        ]);
})();