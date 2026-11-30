import { json } from '@sveltejs/kit';
import { searchAdvanced } from '$lib/api/search';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({url, fetch, locals, setHeaders}) => {
    setHeaders({
        'cache-control': 'private, no-store'
    });

    const query = url.searchParams.get('query')?.trim() ?? '';

    if (!query) {
        return json({ results: [] });
    }

    if (query.length > 200) {
        return json(
            { error: 'Search query too long' },
            { status: 400 }
        );
    }

    try {
        const response = await searchAdvanced(
            fetch,
            {
                query,
                category: url.searchParams.get('category') || undefined,
                types: url.searchParams.get('types') || undefined,
                contentRating: url.searchParams.get('contentRating') || undefined,
                subtitleLanguage: url.searchParams.get('subtitleLanguage') || undefined
            },
            locals.region
        );

        return json(response);

    } catch (error) {
        console.warn(
            'Advanced search unavailable:',
            error instanceof Error ? error.message : error
        );

        return json(
            { error: 'Search temporarily unavailable' },
            { status: 503 }
        );
    }
};