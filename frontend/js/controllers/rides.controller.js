(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .controller('RidesController', [
            '$scope',
            '$http',
            '$document',
            function ($scope, $http, $document) {
                function defaultFilters() {
                    return {
                        origin: '',
                        destination: '',
                        date: null,
                        min_seats: null,
                        min_price: null,
                        max_price: null,
                        sort_by: 'departure',
                        sort_order: 'asc',
                        limit: 5
                    };
                }

                $scope.filters = defaultFilters();
                var appliedFilters = angular.copy($scope.filters);
                $scope.seatOptions = [
                    { value: 1, label: '1' },
                    { value: 2, label: '2' },
                    { value: 3, label: '3' },
                    { value: 4, label: '4' },
                    { value: 5, label: '5' },
                    { value: 6, label: '6' },
                    { value: 7, label: '7' },
                    { value: 8, label: '8+' }
                ];
                $scope.limitOptions = [5, 10, 20];
                $scope.rides = [];
                $scope.pagination = {
                    total: 0,
                    page: 1,
                    limit: 5,
                    totalPages: 0
                };
                $scope.loading = true;
                $scope.error = null;
                $scope.priceRangeError = false;

                $scope.clearPriceRangeError = function () {
                    $scope.priceRangeError = false;
                };

                function formatLocalDate(dateObj) {
                    if (!(dateObj instanceof Date) || isNaN(dateObj.getTime())) {
                        return null;
                    }
                    var year = dateObj.getFullYear();
                    var month = String(dateObj.getMonth() + 1).padStart(2, '0');
                    var day = String(dateObj.getDate()).padStart(2, '0');
                    return year + '-' + month + '-' + day;
                }

                var now = new Date();
                $scope.minDateObj = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate() - 1);
                $scope.maxDateObj = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate() + 1);
                $scope.minDate = formatLocalDate($scope.minDateObj);
                $scope.maxDate = formatLocalDate($scope.maxDateObj);

                function formatError(err, fallback) {
                    if (err.data && Array.isArray(err.data.details) && err.data.details.length > 0) {
                        return err.data.details.map(function (d) {
                            return d.message;
                        }).join(' ');
                    }
                    return (err.data && err.data.error) || fallback;
                }

                $scope.hasPriceRangeError = function () {
                    return (
                        $scope.filters.min_price !== null &&
                        $scope.filters.min_price !== undefined &&
                        $scope.filters.max_price !== null &&
                        $scope.filters.max_price !== undefined &&
                        $scope.filters.min_price > $scope.filters.max_price
                    );
                };

                function buildParams(page) {
                    var params = {
                        sort_by: appliedFilters.sort_by,
                        sort_order: appliedFilters.sort_order,
                        page: page,
                        limit: appliedFilters.limit
                    };

                    if (appliedFilters.origin && appliedFilters.origin.trim()) {
                        params.origin = appliedFilters.origin.trim();
                    }
                    if (appliedFilters.destination && appliedFilters.destination.trim()) {
                        params.destination = appliedFilters.destination.trim();
                    }
                    if (appliedFilters.date) {
                        var formatted = formatLocalDate(appliedFilters.date);
                        if (formatted) {
                            params.date = formatted;
                        }
                    }
                    if (appliedFilters.min_seats !== null && appliedFilters.min_seats !== undefined) {
                        params.min_seats = appliedFilters.min_seats;
                    }
                    if (appliedFilters.min_price !== null && appliedFilters.min_price !== undefined) {
                        params.min_price = appliedFilters.min_price;
                    }
                    if (appliedFilters.max_price !== null && appliedFilters.max_price !== undefined) {
                        params.max_price = appliedFilters.max_price;
                    }

                    return params;
                }

                function fetchRides(page) {
                    $scope.loading = true;
                    $scope.error = null;

                    $http.get('/api/rides', { params: buildParams(page) })
                        .then(function (response) {
                            $scope.rides = response.data.data || [];
                            $scope.pagination = response.data.pagination || {
                                total: 0,
                                page: page,
                                limit: $scope.filters.limit,
                                totalPages: 0
                            };
                        })
                        .catch(function (err) {
                            $scope.rides = [];
                            $scope.error = formatError(err, 'Failed to load rides.');
                        })
                        .finally(function () {
                            $scope.loading = false;
                        });
                }

                $scope.search = function (form) {
                    $scope.priceRangeError = $scope.hasPriceRangeError();

                    var hasFormError =
                        form &&
                        (form.date.$invalid ||
                            form.minPrice.$error.min ||
                            form.minPrice.$error.max ||
                            form.minPrice.$error.number ||
                            form.maxPrice.$error.min ||
                            form.maxPrice.$error.max ||
                            form.maxPrice.$error.number);

                    if (hasFormError || $scope.priceRangeError) {
                        if (form) {
                            form.$setSubmitted();
                        }
                        return;
                    }
                    if (form) {
                        form.$setPristine();
                        form.$setUntouched();
                    }
                    appliedFilters = angular.copy($scope.filters);
                    fetchRides(1);
                };

                $scope.resetFilters = function (form) {
                    $scope.filters = defaultFilters();
                    appliedFilters = angular.copy($scope.filters);
                    $scope.priceRangeError = false;

                    var dateEl = $document[0].getElementById('filterDate');
                    if (dateEl) {
                        dateEl.value = '';
                    }

                    if (form) {
                        ['date', 'minPrice', 'maxPrice'].forEach(function (fieldName) {
                            if (form[fieldName]) {
                                form[fieldName].$setViewValue('');
                                form[fieldName].$render();
                            }
                        });
                        form.$setPristine();
                        form.$setUntouched();
                    }
                    fetchRides(1);
                };

                $scope.goToPage = function (page) {
                    if (page < 1 || page > $scope.pagination.totalPages || page === $scope.pagination.page) {
                        return;
                    }
                    fetchRides(page);
                };

                $scope.pageNumbers = function () {
                    var pages = [];
                    for (var i = 1; i <= $scope.pagination.totalPages; i++) {
                        pages.push(i);
                    }
                    return pages;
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

                fetchRides(1);
            }
        ]);
})();