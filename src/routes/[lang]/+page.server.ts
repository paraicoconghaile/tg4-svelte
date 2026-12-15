import type { PageServerLoad } from './$types';
import { getRails } from '$lib/api/tg4_1';

export const load: PageServerLoad = async ({ params, setHeaders, locals }) => {
    /* setHeaders({
        'cache-control': 'public, max-age=0, s-maxage=900'
    }); */

    setHeaders({
        'cache-control': 'no-store'
    });

    //console.log('*** HOMEPAGE REGION ***', locals.region);

    const rails = await getRails(locals.region);

    // Do not include personalised Continue Watching items in public HTML.
    const publicRails = {
        ...rails,
        rails: rails.rails.map((rail) =>
            rail.type === 'CONTINUE_WATCHING'
                ? { ...rail, items: [] }
                : rail
        )
    };

    return {
        lang: params.lang,
        rails: publicRails
    };
};