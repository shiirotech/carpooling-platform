(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .controller('RideDetailController', [
            '$scope',
            '$http',
            '$routeParams',
            '$window',
            'AuthService',
            'ToastService',
            function ($scope, $http, $routeParams, $window, AuthService, ToastService) {
                var rideId = $routeParams.id;
                var backTargets = {
                    bookings: { href: '#!/bookings', label: 'Back to My Bookings' },
                    'driver-rides': { href: '#!/driver/rides', label: 'Back to My Rides' },
                    'admin-rides': { href: '#!/admin/rides', label: 'Back to All Rides' }
                };
                $scope.backLink = backTargets[$routeParams.from] || {
                    href: '#!/rides',
                    label: 'Back to Find Rides'
                };

                $scope.loading = true;
                $scope.error = null;
                $scope.ride = null;

                $scope.ratingsSummary = { total_ratings: 0, average_rating: null };
                $scope.ratings = [];
                $scope.loadingRatings = false;
                $scope.ratingsError = null;

                $scope.bookingData = { seats: 1 };
                $scope.bookingError = null;
                $scope.submittingBooking = false;

                function formatError(err, fallback) {
                    if (err.data && Array.isArray(err.data.details) && err.data.details.length > 0) {
                        return err.data.details.map(function (d) {
                            return d.message;
                        }).join(' ');
                    }
                    return (err.data && err.data.error) || fallback;
                }

                $scope.isLoggedIn = function () {
                    return AuthService.isLoggedIn();
                };

                $scope.hasRole = function (role) {
                    return AuthService.hasRole(role);
                };

                $scope.isOwnRide = function () {
                    var user = AuthService.getUser();
                    return Boolean(user && $scope.ride && user.id === $scope.ride.driver_id);
                };

                $scope.isPastDeparture = function () {
                    return Boolean($scope.ride && new Date($scope.ride.departure) <= new Date());
                };

                $scope.canBook = function () {
                    return (
                        $scope.isLoggedIn() &&
                        $scope.hasRole('Passenger') &&
                        !$scope.isOwnRide() &&
                        $scope.ride &&
                        $scope.ride.status === 'open' &&
                        $scope.ride.free_seats > 0 &&
                        !$scope.isPastDeparture()
                    );
                };

                $scope.statusBadgeClass = function (status) {
                    var map = {
                        open: 'bg-success',
                        full: 'bg-warning text-dark',
                        departed: 'bg-info text-dark',
                        finished: 'bg-secondary',
                        cancelled: 'bg-danger'
                    };
                    return map[status] || 'bg-secondary';
                };

                function loadDriverRatings(driverId) {
                    $scope.loadingRatings = true;
                    $scope.ratingsError = null;
                    $http.get('/api/ratings', { params: { driver_id: driverId } })
                        .then(function (response) {
                            $scope.ratingsSummary = response.data.summary || {
                                total_ratings: 0,
                                average_rating: null
                            };
                            $scope.ratings = response.data.ratings || [];
                        })
                        .catch(function (err) {
                            $scope.ratings = [];
                            $scope.ratingsError = formatError(err, 'Failed to load driver reviews.');
                        })
                        .finally(function () {
                            $scope.loadingRatings = false;
                        });
                }

                function loadRide() {
                    $scope.loading = true;
                    $scope.error = null;

                    $http.get('/api/rides/' + rideId)
                        .then(function (response) {
                            $scope.ride = response.data;
                            loadDriverRatings($scope.ride.driver_id);
                        })
                        .catch(function (err) {
                            $scope.error = formatError(err, 'Failed to load ride details.');
                        })
                        .finally(function () {
                            $scope.loading = false;
                        });
                }

                $scope.bookRide = function (form) {
                    $scope.bookingError = null;
                    if (
                        form.$invalid ||
                        !$scope.ride ||
                        $scope.bookingData.seats < 1 ||
                        $scope.bookingData.seats > $scope.ride.free_seats
                    ) {
                        form.$setSubmitted();
                        return;
                    }

                    $scope.submittingBooking = true;
                    $http.post('/api/bookings', {
                        ride_id: $scope.ride.id,
                        seats: $scope.bookingData.seats
                    })
                        .then(function () {
                            ToastService.success('Booking request submitted! Waiting for driver approval.');
                            $scope.bookingData.seats = 1;
                            form.$setPristine();
                            form.$setUntouched();
                        })
                        .catch(function (err) {
                            $scope.bookingError = formatError(err, 'Failed to submit booking request.');
                        })
                        .finally(function () {
                            $scope.submittingBooking = false;
                        });
                };

                $scope.deleteRating = function (ratingId) {
                    if (!$window.confirm('Are you sure you want to remove this rating?')) {
                        return;
                    }

                    $http.delete('/api/ratings/' + ratingId)
                        .then(function () {
                            ToastService.success('Rating removed successfully.');
                            loadRide();
                        })
                        .catch(function (err) {
                            ToastService.error(formatError(err, 'Failed to remove rating.'));
                        });
                };

                loadRide();
            }
        ]);
})();