import { env } from '$env/dynamic/private';
import { error } from '@sveltejs/kit';

const API_KEY = env.TG4_API_KEY;
const NEW_API_KEY = env.TG4_NEW_API_KEY;

// Shared API configuration
const API_TIMEOUT = 5_000;
const API_RETRY_DELAY = 30_000;

// Content cache lifetimes
const RAILS_CACHE_TTL = 60_000;
const CATEGORY_RAILS_CACHE_TTL = 60_000;
const DISCOVER_RAILS_CACHE_TTL = 60_000;
const GENRE_CACHE_TTL = 5 * 60_000;
const SERIES_CACHE_TTL = 5 * 60_000;
const EPISODES_CACHE_TTL = 2 * 60_000;

// Existing Rails configuration
const RAILS_RETRY_DELAY = API_RETRY_DELAY;
const RAILS_TIMEOUT = API_TIMEOUT;

const API_CACHE_MAX_ENTRIES = 500;
const API_MAX_STALE_AGE = 5 * 60_000;

const API_RETRY_MAX_ENTRIES = 500;

type Region = 'IOI' | 'WW';

interface RailsCache {
    cachedRails: any | null;
    cacheExpires: number;
    retryAfter: number;
    pendingRails: Promise<any> | null;
}

const railsCaches: Record<Region, RailsCache> = {
    IOI: {
        cachedRails: null,
        cacheExpires: 0,
        retryAfter: 0,
        pendingRails: null
    },
    WW: {
        cachedRails: null,
        cacheExpires: 0,
        retryAfter: 0,
        pendingRails: null
    }
};

export type Tg4Territory = {
    region: string | null;
    countryCode: string | null;
    city: string | null;
};

export type Tg4ApiResponse<T> = {
    data: T;
    territory: Tg4Territory;
};

export type Tg4VideoResponse = {
    title?: string;
    categories?: unknown[];
    series?: {
        slug?: string;
    };
    video: {
        providerId: string;
        referenceId?: string;
        customFields?: {
            title?: string;
            seriestitle?: string;
            series?: string | number;
            episode?: string | number;
            p_prodcode?: string;
            s_prodcode?: string;
        };
        seasonNumber?: number;
        descriptionGa?: string;
        descriptionEn?: string;
        image?: {
            large?: string;
            original?: string;
            xLarge?: string;
        };
        poster?: string;
        duration?: number;
        airDate?: string;
        subtitles?: unknown;
        contentRating?: string;
    };
};

export class Tg4ApiError extends Error {
    constructor(
        public status: number,
        message = `TG4 API Error: ${status}`
    ) {
        super(message);
        this.name = 'Tg4ApiError';
    }
}

function getTg4Territory(response: Response): Tg4Territory {
    return {
        region: response.headers.get('x-tg4-region'),
        countryCode: response.headers.get('x-tg4-country-code'),
        city: response.headers.get('x-tg4-city')
    };
}

async function fetchTg4Api<T>(url: string, init?: RequestInit): Promise<Tg4ApiResponse<T>> {
    const response = await fetch(url, init);

    if (!response.ok) {
        console.error('*** TG4 API REQUEST FAILED ***', {endpoint: new URL(url).pathname, status: response.status, region: new Headers(init?.headers).get('X-TG4-Region')});

        if (response.status === 451) {
            error(451, 'Content not available in your region');
        }

        if ([400, 404, 410].includes(response.status)) {
            error(404, 'Content not found');
        }

        throw new Tg4ApiError(response.status);
    }

    const territory = getTg4Territory(response);
    const data = (await response.json()) as T;

    return { data, territory };
}

const apiCache = new Map<string, {
    data: any;
    expires: number;
    retryAfter: number;
}>();

const pendingRequests = new Map<string, Promise<any>>();

const pendingVideoRequests = new Map<string, Promise<Tg4ApiResponse<Tg4VideoResponse>>>();

const apiRetryCooldowns = new Map<string, number>();

function setApiRetryCooldown(key: string) {
    const now = Date.now();

    // Remove expired cooldowns
    for (const [cacheKey, retryAfter] of apiRetryCooldowns) {
        if (now >= retryAfter) {
            apiRetryCooldowns.delete(cacheKey);
        }
    }

    apiRetryCooldowns.delete(key);
    apiRetryCooldowns.set(key, now + API_RETRY_DELAY);

    // Prevent unlimited memory growth
    while (apiRetryCooldowns.size > API_RETRY_MAX_ENTRIES) {
        const oldestKey = apiRetryCooldowns.keys().next().value;

        if (oldestKey === undefined) break;

        apiRetryCooldowns.delete(oldestKey);
    }
}

function enforceApiCacheLimit() {
    while (apiCache.size > API_CACHE_MAX_ENTRIES) {
        const oldestKey = apiCache.keys().next().value;

        if (oldestKey === undefined) break;

        apiCache.delete(oldestKey);
    }
}

function canServeStale(expires: number): boolean {
    return Date.now() < expires + API_MAX_STALE_AGE;
}

function isTemporaryApiFailure(error: unknown): boolean {
    if (error instanceof Tg4ApiError) {
        return (
            error.status === 408 ||
            error.status === 429 ||
            (error.status >= 500 && error.status <= 599)
        );
    }

    return (
        error instanceof TypeError ||
        (
            error instanceof Error &&
            ['TimeoutError', 'AbortError'].includes(error.name)
        )
    );
}

async function getCachedApiData(key: string, url: string, ttl: number, notFoundOn400 = false, region?: Region) {
    const now = Date.now();
    const cached = apiCache.get(key);

    if (cached && now < cached.expires) {
        // Move recently accessed entry to the end of the Map
        apiCache.delete(key);
        apiCache.set(key, cached);

        return structuredClone(cached.data);
    }

    if (cached && now < cached.retryAfter && canServeStale(cached.expires)) {
        return structuredClone(cached.data);
    }

    const retryAfter = apiRetryCooldowns.get(key);

    if (retryAfter !== undefined) {
        if (now < retryAfter) {
            throw new Tg4ApiError(503, 'API temporarily unavailable');
        }

        apiRetryCooldowns.delete(key);
    }

    let pending = pendingRequests.get(key);

    if (!pending) {
        pending = (async () => {
            try {
                const response = await fetch(url, {
                    headers: {
                        'Content-Type': 'application/json',
                        'x-api-key': API_KEY,
                        ...(region ? { 'X-TG4-Region': region } : {})
                    },
                    signal: AbortSignal.timeout(API_TIMEOUT)
                });

                if (!response.ok) {
                    if (notFoundOn400 && [400, 404, 410].includes(response.status)) {
                        apiCache.delete(key);

                        console.warn(`Unavailable content removed from cache: ${key}`, {
                            status: response.status
                        });

                        return null;
                    }

                    throw new Tg4ApiError(response.status);
                }

                const data = await response.json();

                apiRetryCooldowns.delete(key);

                // Move refreshed entry to the end of the Map
                apiCache.delete(key);

                apiCache.set(key, {
                    data,
                    expires: Date.now() + ttl,
                    retryAfter: 0
                });

                enforceApiCacheLimit();

                return data;
            } catch (error) {
                console.error(`API request failed: ${key}`, error);

                if (!isTemporaryApiFailure(error)) {
                    apiCache.delete(key);

                    console.warn(`Non-transient API failure: ${key}`);

                    throw error;
                }

                if (cached && canServeStale(cached.expires)) {
                    apiCache.delete(key);

                    apiCache.set(key, {
                        ...cached,
                        retryAfter: Date.now() + API_RETRY_DELAY
                    });

                    enforceApiCacheLimit();

                    console.warn(`Serving stale cache: ${key}`);
                    return cached.data;
                }

                if (cached) {
                    apiCache.delete(key);
                    console.warn(`Stale cache expired: ${key}`);
                }

                setApiRetryCooldown(key);

                throw error;
            }
        })().finally(() => {
            pendingRequests.delete(key);
        });

        pendingRequests.set(key, pending);
    }

    return structuredClone(await pending);
}

export interface GenreProgramme {
    slug: string;
    name: string;
    descGa?: string;
    descEn?: string;
}

export async function getGenre(genre: string, skip = 0, limit = 24, region: Region = 'WW'): Promise<GenreProgramme[]> {
    const url =
        `https://api.tg4dev.com/api/series?skip=${skip}&limit=${limit}&category=${encodeURIComponent(genre)}&sites=TG4`;

    return getCachedApiData(
        `genre:${region}:${genre}:${skip}:${limit}`,
        url,
        GENRE_CACHE_TTL,
        false,
        region
    );
}

export interface SeriesVideo {
    displayTitle: string;
    vid: string;
    episodeNumber: number;
    seasonNumber: number;
    duration: number;
    geoRestricted: boolean;
    contentRating: string;
    pCode: string;

    customFields: {
        s_prodcode: string;
        seriesdescg?: string;
        seriesdesce?: string;
    };

    image?: {
        original?: string;
        large?: string;
        xLarge?: string;
    };

    poster?: string;
    descriptionGa?: string;
    descriptionEn?: string;
}

export interface SeriesVideosResponse {
    videos?: SeriesVideo[];
}

export async function getSeriesVideos(seriesTitle: string, seasonNumber: number, region: Region = 'WW'): Promise<SeriesVideosResponse | null> {
    const url =
        `https://api.tg4dev.com/api/series/${encodeURIComponent(seriesTitle)}/${seasonNumber}`;

    return getCachedApiData(
        `episodes:${region}:${seriesTitle}:${seasonNumber}`,
        url,
        EPISODES_CACHE_TTL,
        true,
        region
    );
}

export async function getVideo(videoId: string) {
    const url = `https://api.tg4dev.com/api/videos/${videoId}`;

    const result = await fetchTg4Api(url, {
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': API_KEY
        },
        signal: AbortSignal.timeout(API_TIMEOUT)
    });

    //console.log('Video territory:', result.territory);

    return result.data;
}

export async function getVideoWithTerritory(videoId: string, region: Region = 'WW') {
    const key = `video:${region}:${videoId}`;
    const url = `https://api.tg4dev.com/api/videos/${encodeURIComponent(videoId)}`;

    const now = Date.now();
    const retryAfter = apiRetryCooldowns.get(key);

    // Avoid repeated requests following a temporary API failure
    if (retryAfter !== undefined) {
        if (now < retryAfter) {
            throw new Tg4ApiError(
                503,
                'Video API temporarily unavailable'
            );
        }

        apiRetryCooldowns.delete(key);
    }

    let pending = pendingVideoRequests.get(key);

    // Share simultaneous requests for the same video and region
    if (!pending) {
        pending = (async () => {
            try {
                const result = await fetchTg4Api<Tg4VideoResponse>(
                    url,
                    {
                        headers: {
                            'Content-Type': 'application/json',
                            'x-api-key': API_KEY,
                            'X-TG4-Region': region
                        },
                        signal: AbortSignal.timeout(API_TIMEOUT)
                    }
                );

                apiRetryCooldowns.delete(key);

                return result;

            } catch (error) {
                if (isTemporaryApiFailure(error)) {
                    setApiRetryCooldown(key);

                    console.warn(
                        `Video API retry cooldown: ${key}`
                    );
                }

                throw error;
            }
        })().finally(() => {
            pendingVideoRequests.delete(key);
        });

        pendingVideoRequests.set(key, pending);
    }

    return structuredClone(await pending);
}

export async function getSeries(slug: string, region: Region = 'WW') {
    const url = `https://api.tg4dev.com/api/series/${encodeURIComponent(slug)}`;

    return getCachedApiData(
        `series:${region}:${slug}`,
        url,
        SERIES_CACHE_TTL,
        true,
        region
    );
}

export interface HomeRail {
    type: string;
    items: any[];
    showItemsAsBoxset?: boolean;
    showCategoryOnSeries?: boolean;
}

export interface HomeRailsResponse {
    rails: HomeRail[];
}

export async function getRails(region: Region = 'WW'): Promise<HomeRailsResponse> {
    const cache = railsCaches[region];
    const now = Date.now();

    //console.log('*** GET RAILS CALLED ***', {region, cached: !!cache.cachedRails, pending: !!cache.pendingRails});

    // Return valid cached rails while fresh
    if (cache.cachedRails && now < cache.cacheExpires) {
        return structuredClone(cache.cachedRails);
    }

    // During an API outage, avoid repeated retries
    if (now < cache.retryAfter) {
        if (
            cache.cachedRails &&
            canServeStale(cache.cacheExpires)
        ) {
            return structuredClone(cache.cachedRails);
        }

        return { rails: [] };
    }

    // Share one API request between simultaneous callers in the same region
    if (!cache.pendingRails) {
        cache.pendingRails = (async () => {
            const url = 'https://api.tg4dev.com/api/rails/home?api_key=d3b8f0c1-2e4a-4f5b-9c6d-7e8f9a0b1c2d';

            try {
                console.log('*** TG4 RAILS API REQUEST ***', {region, header: region});

                const response = await fetch(url, {
                    headers: {
                        'X-TG4-Region': region
                    },
                    signal: AbortSignal.timeout(RAILS_TIMEOUT)
                });

                if (!response.ok) {
                    throw new Tg4ApiError(response.status);
                }

                const data = await response.json();

                if (!data || !Array.isArray(data.rails)) {
                    throw new Error('Invalid Rails API response');
                }

                // Cache only successful, valid API responses
                cache.cachedRails = data;
                cache.cacheExpires = Date.now() + RAILS_CACHE_TTL;
                cache.retryAfter = 0;

                return data;

            } catch (error) {
                console.error(`Rails API failed (${region}):`, error);

                cache.retryAfter = Date.now() + RAILS_RETRY_DELAY;

                if (!isTemporaryApiFailure(error)) {
                    cache.cachedRails = null;
                    cache.cacheExpires = 0;

                    console.warn(`Non-transient Rails API failure (${region})`);

                    return { rails: [] };
                }

                if (cache.cachedRails && canServeStale(cache.cacheExpires)) {
                    console.warn(`Serving last-known-good Rails data (${region})`);
                    return cache.cachedRails;
                }

                if (cache.cachedRails) {
                    console.warn(`Stale Rails cache expired (${region})`);
                    cache.cachedRails = null;
                    cache.cacheExpires = 0;
                }

                console.warn(`No Rails cache available (${region}) — serving empty rails`);

                // Cold-start fallback; never store as valid cache
                return { rails: [] };
            }
        })().finally(() => {
            cache.pendingRails = null;
        });
    }

    // Return an independent copy for every request
    return structuredClone(await cache.pendingRails);
}

export async function getCurrentEPG() {
    const url = `https://api.tg4dev.com/api/epg/current`;

    const response = await fetch(url, {
        headers: {
            'Content-Type': 'application/json',
            'x-api-key': API_KEY
        },
        signal: AbortSignal.timeout(API_TIMEOUT)
    });

    if (!response.ok) {
        const body = await response.text();

        console.error('TG4 EPG API ERROR');
        console.error('URL:', url);
        console.error('Status:', response.status);
        console.error('Response:', body);

        throw new Error(
            `API Error: ${response.status}`
        );
    }

    const territory = getTg4Territory(response);
    const epg = await response.json();

    return { epg, territory };
}

export async function getCategoryRails(category: string, region: Region = 'WW') {
    const url = `https://api.tg4dev.com/api/rails/category/${encodeURIComponent(category)}`;

    return getCachedApiData(
        `category-rails:${region}:${category}`,
        url,
        CATEGORY_RAILS_CACHE_TTL,
        false,
        region
    );
}

export async function getContinueWatching(peachSid: string, region: Region = 'WW') {
    const url = `https://api.tg4dev.com/api/user/continue-watching`;

    const response = await fetch(url, {
        headers: {
            'Content-Type': 'application/json',
            'X-Peach-Authorization': `sessionToken ${peachSid}`
        },
        signal: AbortSignal.timeout(API_TIMEOUT)
    });

    if (response.status === 401) {
        return [];
    }

    if (!response.ok) {
        const body = await response.text();

        console.error('TG4 CONTINUE WATCHING API ERROR');
        console.error('URL:', url);
        console.error('Status:', response.status);
        console.error('Response:', body);

        throw new Error(`API Error: ${response.status}`);
    }

    return response.json();
}

export async function getBookmarks(peachSid: string, skip = 0, limit = 20) {
    const url = new URL('https://api.tg4dev.com/api/user/bookmarks');

    url.searchParams.set('skip', String(skip));
    url.searchParams.set('limit', String(limit));

    const response = await fetch(url.toString(), {
        headers: {
            'Content-Type': 'application/json',
            'X-Peach-Authorization': `sessionToken ${peachSid}`
        },
        signal: AbortSignal.timeout(API_TIMEOUT)
    });

    if (response.status === 401) {
        return [];
    }

    if (!response.ok) {
        const body = await response.text();

        console.error('TG4 BOOKMARKS API ERROR');
        console.error('URL:', url.toString());
        console.error('Status:', response.status);
        console.error('Response:', body);

        throw new Error(`API Error: ${response.status}`);
    }

    return response.json();
}

export async function getHistory(peachSid: string) {
    const url = `https://api.tg4dev.com/api/user/history`;

    const response = await fetch(url, {
        headers: {
            'Content-Type': 'application/json',
            'X-Peach-Authorization': `sessionToken ${peachSid}`
        },
        signal: AbortSignal.timeout(API_TIMEOUT)
    });

    if (response.status === 401) {
        return [];
    }

    if (!response.ok) {
        const body = await response.text();

        console.error('TG4 HISTORY API ERROR');
        console.error('URL:', url);
        console.error('Status:', response.status);
        console.error('Response:', body);

        throw new Error(`API Error: ${response.status}`);
    }

    return response.json();
}

export async function getDiscoverRails(region: Region = 'WW') {
    const url = 'https://api.tg4dev.com/api/rails/discover';

    return getCachedApiData(
        `discover-rails:${region}`,
        url,
        DISCOVER_RAILS_CACHE_TTL,
        false,
        region
    );
}