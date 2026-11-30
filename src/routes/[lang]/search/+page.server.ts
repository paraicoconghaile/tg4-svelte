import { loadSearchCollection } from '$lib/api/search';

export async function load({ params, fetch, setHeaders, locals }) {
    setHeaders({
        'Cache-Control': 'no-store'
    });

    try {
        const collection = await loadSearchCollection(
            fetch,
            locals.region
        );

        return {
            lang: params.lang,
            collection,
            results: collection.items ?? []
        };
    } catch (err) {
        console.error('Search collection error:', err);

        // Keep the Search page available if the API fails
        return {
            lang: params.lang,
            collection: { items: [] },
            results: []
        };
    }
}