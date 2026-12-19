(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .controller('BookingsController', [
            '$scope',
            '$http',
            '$window',
            'AuthService',
            'ToastService',
            function ($scope, $http, $window, AuthService, ToastService) {
                $scope.bookings = [];
                $scope.myRatingsByRide = {};
                $scope.filters = { status: 'all' };
                $scope.loading = true;
                $scope.error = null;
                $scope.cancellingId = null;

                // Inline rating form state (one ride open at a time)
                $scope.ratingRideId = null;
                $scope.ratingData = { value: 5, comment: '' };
                $scope.ratingError = null;
                $scope.submittingRating = false;

                $scope.ratingOptions = [
                    { value: 5, label: '5 - Excellent' },
                    { value: 4, label: '4 - Good' },
                    { value: 3, label: '3 - Decent' },
                    { value: 2, label: '2 - Bad' },
                    { value: 1, label: '1 - Awful' }
                ];

                function formatError(err, fallback) {
                    if (err.data && Array.isArray(err.data.details) && err.data.details.length > 0) {
                        return err.data.details.map(function (d) {
                            return d.message;
                        }).join(' ');
                    }
                    return (err.data && err.data.error) || fallback;
                }

                function loadMyRatings() {
                    var currentUser = AuthService.getUser();
                    if (!currentUser) {
                        return;
                    }

                    $http.get('/api/ratings')
                        .then(function (response) {
                            var map = {};
                            var list = (response.data && response.data.ratings) || [];
                            list.forEach(function (rt) {
                                if (rt.passenger_id === currentUser.id) {
                                    map[rt.ride_id] = rt;
                                }
                            });
                            $scope.myRatingsByRide = map;
                        })
                        .catch(function () {
                            // Non-blocking: backend still enforces once-per-ride rating uniqueness
                        });
                }

                function normalizeSqliteUtc(value) {
                    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
                        return value.replace(' ', 'T') + 'Z';
                    }
                    return value;
                }

                function loadBookings() {
                    $scope.loading = true;
                    $scope.error = null;

                    var params = {};
                    if ($scope.filters.status && $scope.filters.status !== 'all') {
                        params.status = $scope.filters.status;
                    }

                    $http.get('/api/bookings', { params: params })
                        .then(function (response) {
                            $scope.bookings = (response.data || []).map(function (b) {
                                b.created_at = normalizeSqliteUtc(b.created_at);
                                return b;
                            });
                            loadMyRatings();
                        })
                        .catch(function (err) {
                            $scope.bookings = [];
                            $scope.error = formatError(err, 'Failed to load your bookings.');
                        })
                        .finally(function () {
                            $scope.loading = false;
                        });
                }

                $scope.onStatusChange = function () {
                    $scope.ratingRideId = null;
                    $scope.ratingError = null;
                    loadBookings();
                };

                $scope.canCancel = function (booking) {
                    if (!booking) {
                        return false;
                    }
                    var bookingActive = booking.status === 'pending' || booking.status === 'accepted';
                    var rideAllowsCancel = booking.ride_status === 'open' || booking.ride_status === 'full';
                    var isFuture = new Date(booking.departure) > new Date();
                    return bookingActive && rideAllowsCancel && isFuture;
                };

                $scope.getMyRating = function (rideId) {
                    return $scope.myRatingsByRide[rideId] || null;
                };

                $scope.canRate = function (booking) {
                    return Boolean(
                        booking &&
                        booking.status === 'accepted' &&
                        booking.ride_status === 'finished' &&
                        !$scope.getMyRating(booking.ride_id)
                    );
                };

                $scope.bookingBadgeClass = function (status) {
                    var map = {
                        pending: 'bg-warning text-dark',
                        accepted: 'bg-success',
                        rejected: 'bg-danger',
                        cancelled: 'bg-secondary'
                    };
                    return map[status] || 'bg-secondary';
                };

                $scope.rideBadgeClass = function (status) {
                    var map = {
                        open: 'bg-success',
                        full: 'bg-warning text-dark',
                        departed: 'bg-info text-dark',
                        finished: 'bg-secondary',
                        cancelled: 'bg-danger'
                    };
                    return map[status] || 'bg-secondary';
                };

                $scope.cancelBooking = function (booking) {
                    if (!$window.confirm('Are you sure you want to cancel your booking for ' + booking.origin + ' -> ' + booking.destination + '?')) {
                        return;
                    }

                    $scope.cancellingId = booking.id;
                    $http.delete('/api/bookings/' + booking.id)
                        .then(function (response) {
                            ToastService.success((response.data && response.data.message) || 'Booking cancelled successfully.');
                            loadBookings();
                        })
                        .catch(function (err) {
                            ToastService.error(formatError(err, 'Failed to cancel booking.'));
                        })
                        .finally(function () {
                            $scope.cancellingId = null;
                        });
                };

                $scope.openRatingForm = function (booking) {
                    $scope.ratingRideId = booking.ride_id;
                    $scope.ratingData = { value: 5, comment: '' };
                    $scope.ratingError = null;
                };

                $scope.closeRatingForm = function () {
                    $scope.ratingRideId = null;
                    $scope.ratingError = null;
                };

                $scope.submitRating = function (form, booking) {
                    $scope.ratingError = null;
                    if (form.$invalid) {
                        form.$setSubmitted();
                        return;
                    }

                    var trimmedComment = ($scope.ratingData.comment || '').trim();
                    $scope.submittingRating = true;

                    $http.post('/api/ratings', {
                        ride_id: booking.ride_id,
                        value: $scope.ratingData.value,
                        comment: trimmedComment || null
                    })
                        .then(function (response) {
                            $scope.myRatingsByRide[booking.ride_id] = {
                                id: response.data.rating_id,
                                value: response.data.value,
                                comment: response.data.comment,
                                ride_id: booking.ride_id
                            };
                            $scope.ratingRideId = null;
                            ToastService.success('Rating submitted successfully. Thank you for your feedback!');
                        })
                        .catch(function (err) {
                            $scope.ratingError = formatError(err, 'Failed to submit rating.');
                        })
                        .finally(function () {
                            $scope.submittingRating = false;
                        });
                };

                loadBookings();
            }
        ]);
})();