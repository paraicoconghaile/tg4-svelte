<script lang="ts">
    import emblaCarouselSvelte from 'embla-carousel-svelte';
    import type { EmblaCarouselType } from 'embla-carousel';
    import type { EmblaOptionsType } from 'embla-carousel';
    import irelandFlag from '$lib/assets/icons/irl_icon.svg';
    import { onMount, untrack } from 'svelte';
    import { withBase } from '$lib/utils/paths';
    import { railGlyphs } from '$lib/utils/railGlyphs';

    let emblaApi: EmblaCarouselType | undefined;

    const options: EmblaOptionsType = {
        loop: false,
        align: 'start',
        slidesToScroll: 1,
        containScroll: 'trimSnaps'
    };

    function previous() {
        emblaApi?.scrollPrev();
    }

    function next() {
        emblaApi?.scrollNext();
    }

    function onEmblaInit(event: CustomEvent) {
        emblaApi = event.detail;
    }

    let {
        rail,
        isIrish,
        showNext = true
    } = $props();

    /* $effect(() => {
        console.log('Rail glyph:', rail.backgroundGlyph);
        console.log('Glyph URL:', glyphUrl);
        console.log('Glyph position:', glyphPosition);
    }); */

    let glyphUrl = $derived(
        rail.backgroundGlyph
            ? railGlyphs[rail.backgroundGlyph]
            : undefined
    );

    let glyphPosition = $derived(
        (rail.backgroundGlyphPosition ?? 'BOTTOM_MIDDLE')
            .toLowerCase()
            .replaceAll('_', '-')
    );

    let streams = $state(untrack(() => rail.items.map((item: any) => item.stream)));

    let progressKey = $state(0);

    $effect(() => {
        streams = rail.items.map((item: any) => item.stream);
    });

    function formatTime(dateString: string) {
        return new Date(dateString).toLocaleTimeString(
            isIrish ? 'ga-IE' : 'en-IE',
            {
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            }
        );
    }

    function getProgress(show: any) {
        const start = new Date(show.startTime).getTime();
        const end = new Date(show.endTime).getTime();
        const now = Date.now();

        const duration = end - start;
        const elapsed = now - start;

        return Math.min(
            Math.max((elapsed / duration) * 100, 0),
            100
        );
    }

    async function refreshEPG() {
        try {
            const response = await fetch(withBase('/api/epg'));

            if (!response.ok) {
                throw new Error(`EPG request failed: ${response.status}`);
            }

            const epg = await response.json();

            if (!Array.isArray(epg.streams)) return;

            streams = rail.items.map((item: any) => {
                const originalStream = item.stream;

                return epg.streams.find(
                    (updated: any) => updated.stream === originalStream.stream
                ) ?? originalStream;
            });

            progressKey++;
        } catch (error) {
            console.error('Failed to refresh Live rail EPG:', error);
        }
    }

    onMount(() => {
        void refreshEPG();

        const interval = setInterval(refreshEPG, 60_000);

        return () => clearInterval(interval);
    });
</script>

<section
    class="rail"
    style:--rail-background={rail.backgroundColor ?? 'var(--tg4-grey-2)'}
    style:--rail-text={rail.textColor ?? 'inherit'}
>
    {#if glyphUrl}
        <div
            class={`rail-glyph glyph-${glyphPosition}`}
            style:--glyph-url={`url("${glyphUrl}")`}
            style:--glyph-color={rail.backgroundGlyphColor ?? 'transparent'}
            aria-hidden="true"
        ></div>
    {/if}

    {#if rail.titleEn || rail.titleGa || rail.subtitleEn || rail.subtitleGa}
        <div class="rail-heading">
            {#if rail.titleEn || rail.titleGa}
                <h2>{isIrish ? rail.titleGa : rail.titleEn}</h2>
            {/if}
            {#if rail.subtitleEn || rail.subtitleGa}
                <p>{isIrish ? rail.subtitleGa : rail.subtitleEn}</p>
            {/if}
        </div>
    {/if}

    <div class="carousel-wrapper">
        <button class="arrow left" class:has-current-show={streams.some((stream: any) => stream.currentShow)} onclick={previous} aria-label="Previous live channels">‹</button>

        <div class="embla" use:emblaCarouselSvelte={{options, plugins:[]}} onemblaInit={onEmblaInit}>
            <div class="embla__container">
                <!-- {#each streams.filter((stream: any) => stream.state === 'ONAIR' && stream.currentShow) as stream} -->
                {#each streams.filter((stream: any) => stream.state === 'ONAIR') as stream}
                    {@const show = stream.currentShow}
                    {@const nextshow = stream.nextShow}
                    {@const programmeImage = stream.currentShow?.image?.thumbnail || stream.currentShow?.image?.large}
                    {@const imageUrl = programmeImage || stream.logoUrl}

                    <div class="embla__slide">
                        <!-- <a class="live-card" href={withBase(`/${isIrish ? 'ga' : 'en'}/player/live/${stream.stream}`)}>
                            <div class="live-image">
                                <img src={stream.logoUrl} alt={stream.stream} />
                                {#key `${show.startTime}-${progressKey}`}
                                    <div class="progress-track">
                                        <div class="progress-bar"  style={`width: 100%; animation-duration: ${new Date(show.endTime).getTime() - new Date(show.startTime).getTime()}ms; animation-delay: -${Date.now() - new Date(show.startTime).getTime()}ms;`}></div>
                                    </div>
                                {/key}
                            </div>

                            <div class="programme">
                                <h3>
                                    {show.title}

                                    {#if show.availability === 'IRELAND_ONLY'}
                                        <span class="ireland-flag">
                                            <img src={irelandFlag} alt="Ireland only" />
                                        </span>
                                    {/if}
                                </h3>

                                <p>{formatTime(show.startTime)} – {formatTime(show.endTime)}</p>
                            </div>
                            {#if showNext && nextshow?.title}
                                <div class="nextprogramme">
                                    <p>{isIrish ? 'Ag teacht:' : 'Next'} {nextshow.title}</p>
                                </div>
                            {/if}
                        </a> -->

                        <a class="live-card" href={withBase(`/${isIrish ? 'ga' : 'en'}/player/live/${stream.stream}`)}>
                            <div class="live-image">
                                <img
                                    class="programme-image"
                                    class:logo-fallback={!programmeImage}
                                    src={programmeImage || stream.logoUrl}
                                    alt={stream.currentShow?.title || stream.stream}
                                    onerror={(event) => {
                                        const img = event.currentTarget as HTMLImageElement;

                                        if (img.src !== stream.logoUrl) {
                                            img.src = stream.logoUrl;
                                            img.classList.add('logo-fallback');
                                        }
                                    }}
                                />

                                {#if programmeImage && stream.logoUrl}
                                    <img
                                        class="channel-logo"
                                        src={stream.logoUrl}
                                        alt={stream.stream}
                                    />
                                {/if}

                                {#if show?.startTime && show?.endTime}
                                    <div class="progress-track">
                                        <div
                                            class="progress-bar"
                                            style:width={`${getProgress(show)}%`}
                                        ></div>
                                    </div>
                                {/if}
                            </div>

                            <div class="programme">
                                {#if show}
                                    <h3>
                                        {show.title}

                                        {#if show.availability === 'IRELAND_ONLY'}
                                            <span class="ireland-flag">
                                                <img src={irelandFlag} alt="Ireland only" />
                                            </span>
                                        {/if}
                                    </h3>

                                    {#if show.startTime && show.endTime}
                                        <p>{formatTime(show.startTime)} – {formatTime(show.endTime)}</p>
                                    {/if}
                                {/if}
                            </div>

                            {#if showNext && nextshow?.title}
                                <div class="nextprogramme">
                                    <p>{isIrish ? 'Ag teacht:' : 'Next'} {nextshow.title}</p>
                                </div>
                            {/if}
                        </a>
                    </div>
                {/each}
            </div>
        </div>
        
        <button class="arrow right" class:has-current-show={streams.some((stream: any) => stream.currentShow)} onclick={next} aria-label="Next live channels">›</button>
    </div>
</section>

<style>
.rail {
    max-width: var(--page-width);
    margin: 0 auto;
    position: relative;
    isolation: isolate;
    background-color: var(--rail-background, var(--tg4-grey-2));
    color: var(--rail-text, inherit);
    padding: 30px 0 20px 0;
    margin-bottom: 5px;
}

.rail-heading {
    margin-left: 55px;
}

.rail-heading h2 {
    margin: 0 0 15px;
    font-size: clamp(1.5rem, 2.5vw, 2.5rem);
    font-weight: 400;
}

.rail-heading p {
    margin: 0 0 20px;
    font-size: clamp(1rem, 1.5vw, 1.5rem);
    font-weight: 400;
}

.rail-glyph {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background-color: var(--glyph-color, transparent);

    -webkit-mask-image: var(--glyph-url);
    mask-image: var(--glyph-url);
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-size: auto 100%;
    mask-size: auto 100%;
}

.rail-heading,
.carousel-wrapper {
    position: relative;
    z-index: 1;
}

.glyph-bottom-middle {
    -webkit-mask-position: center bottom;
    mask-position: center bottom;
}

.glyph-bottom-left {
    -webkit-mask-position: left bottom;
    mask-position: left bottom;
}

.glyph-bottom-right {
    -webkit-mask-position: right bottom;
    mask-position: right bottom;
}

.glyph-middle-left {
    -webkit-mask-position: left center;
    mask-position: left center;
}

.glyph-middle-right {
    -webkit-mask-position: right center;
    mask-position: right center;
}

.glyph-top-middle {
    -webkit-mask-position: center top;
    mask-position: center top;
}

.glyph-top-left {
    -webkit-mask-position: left top;
    mask-position: left top;
}

.glyph-top-right {
    -webkit-mask-position: right top;
    mask-position: right top;
}

.carousel-wrapper {
    display: flex;
    align-items: center;
    gap: 10px;
}

.arrow {
    flex: 0 0 45px;
    width: 45px;
    height: 45px;
    border-radius: 50%;
    background: rgba(0,0,0,.6);
    color: white;
    font-size: 2rem;
    cursor: pointer;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: center;
}

.arrow:hover {
    background: rgba(0,0,0,.85);
}

.arrow.left {
    left: 0;
}

.arrow.right {
    right: 0;
}

.arrow.has-current-show {
    margin-top: -105px
}

.embla {
    width: 1330px;
    overflow: hidden;
}

.embla__container {
    display: flex;
}

.embla__slide {
    flex: 0 0 25%;
    min-width: 0;
    padding-right: 6px;
}

/* Live card */
.live-card {
    position: relative;
    display: block;
    box-sizing: border-box;
    background: #2B2A2A;
    color: white;
    text-decoration: none;
    overflow: hidden;
}

.live-image {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #000;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
}

.live-image .programme-image {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.live-image .programme-image.logo-fallback {
    object-fit: contain;
    width: 70%;
    height: 70%;
}

.live-image .channel-logo {
    position: absolute;
    top: 5px;
    right: 5px;
    width: 65px;
    height: auto;
    object-fit: contain;
    z-index: 2;
    pointer-events: none;
}

.progress-track {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 100%;
    height: 5px;
    background: rgba(255, 255, 255, .25);
}

.progress-bar {
    height: 100%;
    background: var(--tg4-pink);
    transition: none;
}

.programme {
    margin-top: 10px;
}

.nextprogramme {
    margin-top: 5px;
}

.programme h3 {
    margin: 0 0 8px;
    font-size: clamp(1.1rem, 1.5vw, 1.4rem);
}

.programme p {
    margin: 0 0 10px;
    font-size: .95rem;
    font-weight: 700;
}

.nextprogramme p {
    margin: 0;
    font-size: .95rem;
    font-weight: 400;
}

.ireland-flag {
    display: inline-flex;
    margin-left: 8px;
}

.ireland-flag img {
    width: 20px;
    height: 20px;
    display: block;
}

@media (max-width: 900px) {
    .embla__slide {
        flex: 0 0 50%;
    }
}

@media (max-width: 550px) {
    .rail {
        width: 100%;
        max-width: none;
        padding: 20px 0 10px 8px;
    }

    .rail-heading {
        margin-left: 0;
        margin-right: 15px;
    }

    .carousel-wrapper {
        display: block;
    }

    .arrow {
        display: none;
    }

    .embla {
        width: 100%;
        overflow: hidden;
    }

    .embla__slide {
        flex: 0 0 85%;
        padding-right: 8px;
        box-sizing: border-box;
    }
}
</style>