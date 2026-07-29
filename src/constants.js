export const DEFAULT_SETTINGS = {
    status: true,
    blurAmount: 20,
    blurImages: true,
    blurVideos: true,
    whitelist: [],
};

export const STATUSES = {
    // the numbers are there to make it easier to sort
    ERROR: "-1ERROR",
    OBSERVED: "0OBSERVED",
    QUEUED: "1QUEUED",
    LOADING: "2LOADING",
    LOADED: "3LOADED",
    PROCESSING: "4PROCESSING",
    PROCESSED: "5PROCESSED",
    DISABLED: "9DISABLED",
};
