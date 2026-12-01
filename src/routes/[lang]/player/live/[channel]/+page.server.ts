import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

const channelSeo = {
    TG4: {
        ga: {
            title: 'Féach Beo ar TG4 | TG4 Player',
            description: 'Féach ar TG4 beo ar líne. Bain sult as cláir Ghaeilge, spórt, ceol, nuacht agus siamsaíocht.'
        },
        en: {
            title: 'Watch TG4 Live | TG4 Player',
            description: 'Watch TG4 live online. Enjoy Irish language television, live sport, music, news and entertainment.'
        }
    },
    TG4PLUSONE: {
        ga: {
            title: 'Féach Beo ar TG4+1 | TG4 Player',
            description: 'Féach ar TG4+1 beo ar líne. Féach ar chláir TG4 uair an chloig níos déanaí.'
        },
        en: {
            title: 'Watch TG4+1 Live | TG4 Player',
            description: 'Watch TG4+1 live online. Enjoy your favourite TG4 programmes one hour later.'
        }
    },
    CULA4: {
        ga: {
            title: 'Féach Beo ar Cúla4 | TG4 Player',
            description: 'Féach ar Cúla4 beo ar líne. Cláracha, cartúin agus siamsaíocht do pháistí i nGaeilge.'
        },
        en: {
            title: 'Watch Cúla4 Live | TG4 Player',
            description: 'Watch Cúla4 live online. Enjoy Irish language children’s programmes, cartoons and entertainment.'
        }
    },
    ONDEMAND: {
        ga: {
            title: 'Féach Beo ar Imeachtaí Eile | TG4 Player',
            description: 'Féach ar imeachtaí beo eile ar TG4 Player.'
        },
        en: {
            title: 'Watch Other Live Events | TG4 Player',
            description: 'Watch additional live events on TG4 Player.'
        }
    }
};

type Channel = keyof typeof channelSeo;

const channelNames: Record<Channel, string> = {
    TG4: 'TG4',
    TG4PLUSONE: 'TG4+1',
    CULA4: 'Cúla4',
    ONDEMAND: 'TG4'
};

const validChannels = new Set(Object.keys(channelSeo));

export const load: PageServerLoad = ({ params, setHeaders }) => {
    if (!validChannels.has(params.channel)) {
        error(404, 'Live channel not found');
    }

    const channel = params.channel as Channel;
    const lang = params.lang === 'ga' ? 'ga' : 'en';

    const baseUrl = 'https://www.tg4.ie';
    const channelPath = `/player/live/${channel}`;

    const canonicalUrl = `${baseUrl}/${lang}${channelPath}`;

    const schema = {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl}#webpage`,
        name: channelSeo[channel][lang].title,
        description: channelSeo[channel][lang].description,
        url: canonicalUrl,
        inLanguage: lang === 'ga' ? 'ga-IE' : 'en-IE',

        publisher: {
            '@type': 'Organization',
            name: 'TG4',
            url: baseUrl
        },

        ...(channel !== 'ONDEMAND' && {
            mainEntity: {
                '@type': 'BroadcastService',
                name: channelNames[channel],
                broadcastDisplayName: channelNames[channel],
                broadcaster: {
                    '@type': 'Organization',
                    name: 'TG4',
                    url: baseUrl
                }
            }
        })
    };

    setHeaders({
        'cache-control': 'public, max-age=0, s-maxage=900'
    });

    return {
        lang: params.lang,
        channel,
        schema,
        seo: {
            ...channelSeo[channel][lang],
            canonicalUrl,
            alternateGaUrl: `${baseUrl}/ga${channelPath}`,
            alternateEnUrl: `${baseUrl}/en${channelPath}`
        }
    };
};