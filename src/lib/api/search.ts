export interface SearchFilters {
    query: string;
    category?: string;
    types?: string;
    contentRating?: string;
    subtitleLanguage?: string;
}

type Region = 'IOI' | 'WW';

const API_TIMEOUT_MS = 5000;

export async function loadSearchCollection(fetchFn: typeof fetch, region: Region = 'WW') {
    const response = await fetchFn(
        'https://api.tg4dev.com/api/collection/search',
        {
            headers: {
                'X-TG4-Region': region
            },
            signal: AbortSignal.timeout(API_TIMEOUT_MS)
        }
    );

    if (!response.ok) {
        throw new Error('Unable to load search collection');
    }

    return response.json();
}

export async function searchAdvanced(fetchFn: typeof fetch, filters: SearchFilters, region: Region = 'WW') {
    const params = new URLSearchParams({
        query: filters.query,
        site: 'TG4'
    });

    if (filters.category) {
        params.set('category', filters.category);
    }

    if (filters.types) {
        params.set('types', filters.types);
    }

    if (filters.contentRating) {
        params.set('contentRating', filters.contentRating);
    }

    if (filters.subtitleLanguage) {
        params.set('subtitleLanguage', filters.subtitleLanguage);
    }

    const response = await fetchFn(
        `https://api.tg4dev.com/api/search/advanced?${params}`,
        {
            headers: {
                'X-TG4-Region': region
            },
            signal: AbortSignal.timeout(API_TIMEOUT_MS)
        }
    );

    if (!response.ok) {
        throw new Error('Unable to search TG4 programmes');
    }

    return response.json();
}