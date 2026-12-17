(function () {
    'use strict';

    angular
        .module('carpoolingApp')
        .factory('ToastService', ['$timeout', function ($timeout) {
            var state = {
                message: null,
                type: 'info'
            };
            var hideTimer = null;

            function clear() {
                if (hideTimer) {
                    $timeout.cancel(hideTimer);
                    hideTimer = null;
                }
                state.message = null;
            }

            function show(message, type, durationMs) {
                clear();
                state.message = message;
                state.type = type || 'info';

                var timeout = durationMs || 4000;
                hideTimer = $timeout(function () {
                    state.message = null;
                    hideTimer = null;
                }, timeout);
            }

            return {
                get: function () {
                    return state;
                },
                show: show,
                success: function (message) {
                    show(message, 'success', 4000);
                },
                error: function (message) {
                    show(message, 'danger', 6000);
                },
                warning: function (message) {
                    show(message, 'warning', 5000);
                },
                clear: clear
            };
        }]);
})();