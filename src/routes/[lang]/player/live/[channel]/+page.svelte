<script lang="ts">
    import { tick } from 'svelte';
    import { onMount, onDestroy } from 'svelte';
    import { withBase } from '$lib/utils/paths';
    import LiveCarousel from '$lib/components/rails/LiveCarousel.svelte';
    import Seo from '$lib/components/seo/Seo.svelte';
    import StructuredData from '$lib/components/seo/StructuredData.svelte';

    let { data } = $props();

    let stream = $state<any>(null);
    let liveStreams = $state<any[]>([]);

    let territory = $state<{countryCode: string | null;} | null>(null);

    async function loadTerritory() {
        try {
            const response = await fetch(withBase('/api/territory'));

            if (!response.ok) {
                throw new Error(`Territory request failed: ${response.status}`);
            }

            territory = await response.json();

            //console.log('LIVE TERRITORY:', territory);
        } catch (error) {
            console.error('Failed to load territory:', error);
        }
    }

    async function refreshEPG() {
        try {
            const response = await fetch(withBase('/api/epg'));

            if (!response.ok) {
                throw new Error(`EPG request failed: ${response.status}`);
            }

            const epg = await response.json();

            const selectedStream = epg.streams?.find(
                (item: any) => item.stream === data.channel
            );

            if (selectedStream) {
                stream = selectedStream;
            }

            if (Array.isArray(epg.streams)) {
                liveStreams = epg.streams;
            }

        } catch (error) {
            console.error('Failed to refresh live EPG:', error);
        }
    }

    onMount(() => {
        loadTerritory();
        refreshEPG();
        const interval = setInterval(refreshEPG, 60_000);
        return () => clearInterval(interval);
    });

    let videoElement: HTMLElement | null = null;
    let player: any = null;
    let brightcovePromise: Promise<void> | null = null;
    let initId = 0;
    let destroyed = false;

    type LiveProgramme = Record<string, string>;

    let currentProgramme = $state<LiveProgramme | null>(null);
    let currentProgrammeKey = $state('');
    let npawPromise: Promise<void> | null = null;

    let currentNpawProgrammeKey = '';

    let nSdkInstance: any = null;
    let nielsenLoaded = false;
    let nielsenEnded = false;
    let nielsenData: any = null;

    let nielsenRefUnixTime: number | null = null;
    let nielsenRefPlayerTime: number | null = null;
    let nielsenPlayheadTimer: ReturnType<typeof setInterval> | null = null;
    let lastNielsenPlayhead: number | null = null;

    let peachPromise: Promise<void> | null = null;
    let peachCollector: any = null;

    let currentPeachProgramme: {
        key: string;
        materialId: string;
        context: any;
        metadata: any;
        started: boolean;
        paused: boolean;
    } | null = null;

    let peachHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

    function loadPeach(): Promise<void> {
        if ((window as any).PeachCollector) {
            return Promise.resolve();
        }

        if (peachPromise) {
            return peachPromise;
        }

        peachPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');

            script.src = 'https://peach-static.ebu.io/peach-collector.min.js';
            script.async = true;

            script.onload = () => {
                console.log('*** LIVE PEACH SDK LOADED ***');
                resolve();
            };

            script.onerror = () => {
                peachPromise = null;
                reject(new Error('Failed to load Live PEACH Collector'));
            };

            document.head.appendChild(script);
        });

        return peachPromise;
    }

    async function initialisePeach() {
        try {
            await loadPeach();

            if (peachCollector) return;

            const PeachCollector = (window as any).PeachCollector;

            if (!PeachCollector) {
                console.error('Live PEACH Collector not available');
                return;
            }

            peachCollector = new PeachCollector(window);
            peachCollector.enableTracking();

            (window as any)._pc = peachCollector;

            peachCollector.init(
                [
                    {
                        sitekey: 'ietg400000000041',
                        payload_func: (payload: any) => {
                            payload.client.device.screen_size =
                                `${window.screen.availWidth}x${window.screen.availHeight}`;

                            payload.client.country_code =
                                territory?.countryCode || '';

                            return payload;
                        }
                    }
                ],
                'TG4 Website'
            );

            peachCollector.sendPageViewEvent();

            //console.log('*** LIVE PEACH INITIALISED ***');

        } catch (error) {
            console.error('Live PEACH initialisation failed:', error);
        }
    }

    function buildPeachLiveMetadata(metadata: any) {
        if (!peachCollector) return null;

        const component = peachCollector.EventContextComponent('player', 'TG4 Player', '');
        const context = peachCollector.mediaContext(null, 'video', null, document.referrer, null, component);

        context.setCustomField('source', 'TG4 Live');
        context.setCustomField('referrer', 'TG4');

        const duration = Math.round(Number(metadata.full_dur_frames || 0) / 25);
        const peachMetadata = peachCollector.EventMetadata('video', 'live', metadata.pcode, metadata.scode, duration);

        const availability = metadata.ioi === 'True' && metadata.ww === 'False' ? 'Ireland Only' : metadata.ioi === 'True' && metadata.ww === 'True' ? 'Worldwide' : '';

        const episodeTitle = metadata.prog_title && metadata.prog_title !== 'NONE' ? metadata.prog_title : metadata.series_title || '';

        peachMetadata.setCustomField('show title', metadata.series_title || '');
        peachMetadata.setCustomField('genre', metadata.genre || '');
        peachMetadata.setCustomField('available', availability);
        peachMetadata.setCustomField('episode title', episodeTitle);
        peachMetadata.setCustomField('episode date', metadata.start_date_time || '');
        peachMetadata.setCustomField('live event', metadata.isLive ?? '');

        return { context, peachMetadata };
    }

    function stopPeachProgramme() {
        if (!peachCollector || !currentPeachProgramme) return;

        const previous = currentPeachProgramme;

        if (!previous.started) {
            currentPeachProgramme = null;
            return;
        }

        try {
            peachCollector.sendMediaStopEvent(
                previous.materialId,
                previous.context,
                null,
                previous.metadata
            );

            /* console.log('*** LIVE PEACH PROGRAMME STOPPED ***', {
                key: previous.key,
                materialId: previous.materialId
            }); */

        } catch (error) {
            console.error('LIVE PEACH STOP failed:', error);
        }

        currentPeachProgramme = null;
    }

    function playPeachProgramme() {
        /* console.log('*** PEACH PLAY DEBUG ***', {
            collector: !!peachCollector,
            programme: currentPeachProgramme?.key,
            started: currentPeachProgramme?.started,
            player: !!player,
            paused: player?.paused?.(),
            disposed: player?.isDisposed?.()
        }); */

        if (!peachCollector || !currentPeachProgramme) return;
        if (currentPeachProgramme.started && !currentPeachProgramme.paused) return;
        if (!player || player.isDisposed?.() || player.paused()) return;

        const programme = currentPeachProgramme;

        try {
            peachCollector.sendMediaPlayEvent(
                programme.materialId,
                programme.context,
                null,
                programme.metadata
            );

            programme.started = true;
            programme.paused = false;

            /* console.log('*** LIVE PEACH PLAY ***', {
                key: programme.key,
                materialId: programme.materialId
            }); */
        } catch (error) {
            console.error('LIVE PEACH PLAY failed:', error);
        }
    }

    function pausePeachProgramme() {
        if (!peachCollector || !currentPeachProgramme?.started) return;
        if (currentPeachProgramme.paused) return;

        const programme = currentPeachProgramme;

        try {
            peachCollector.sendMediaPauseEvent(
                programme.materialId,
                programme.context,
                null,
                programme.metadata
            );

            programme.paused = true;

            /* console.log('*** LIVE PEACH PAUSE ***', {
                key: programme.key,
                materialId: programme.materialId
            }); */

        } catch (error) {
            console.error('LIVE PEACH PAUSE failed:', error);
        }
    }

    function startPeachHeartbeat() {
        if (peachHeartbeatTimer) return;

        peachHeartbeatTimer = setInterval(() => {
            if (!peachCollector || !currentPeachProgramme?.started) return;
            if (!player || player.isDisposed?.() || player.paused()) return;

            const programme = currentPeachProgramme;

            peachCollector.sendMediaHeartbeatEvent(
                programme.materialId,
                programme.context,
                null,
                programme.metadata
            );

            /* console.log('*** LIVE PEACH HEARTBEAT ***', {
                key: programme.key,
                materialId: programme.materialId
            }); */
        }, 60000);
    }

    function loadNpaw(): Promise<void> {
        if ((window as any).youbora) {
            return Promise.resolve();
        }

        if (npawPromise) {
            return npawPromise;
        }

        npawPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://smartplugin.youbora.com/v6/js/adapters/videojs-brightcove/6.8.4/sp.min.js';

            script.onload = () => {
                //console.log('NPAW script loaded');
                resolve();
            };

            script.onerror = () => {
                console.error('Failed to load NPAW script');
                reject(new Error('Failed to load NPAW'));
            };

            document.head.appendChild(script);
        });

        return npawPromise;
    }

    function seekPeachProgramme() {
        if (!peachCollector || !currentPeachProgramme?.started) return;
        if (!player || player.isDisposed?.()) return;

        const programme = currentPeachProgramme;

        try {
            peachCollector.sendMediaSeekEvent(
                programme.materialId,
                programme.context,
                null,
                programme.metadata
            );

            /* console.log('*** LIVE PEACH SEEK ***', {
                key: programme.key,
                materialId: programme.materialId,
                position: player.currentTime()
            }); */
        } catch (error) {
            console.error('LIVE PEACH SEEK failed:', error);
        }
    }

    function loadBrightcove(): Promise<void> {
        if ((window as any).bc) {
            return Promise.resolve();
        }

        if (brightcovePromise) {
            return brightcovePromise;
        }

        brightcovePromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://players.brightcove.net/1555966122001/D0RgRVjpd_default/index.min.js';

            script.onload = () => resolve();

            script.onerror = () => {
                reject(new Error('Failed to load Brightcove'));
            };

            document.head.appendChild(script);
        });

        return brightcovePromise;
    }

    function decodeHtmlEntities(value: string): string {
        const textarea = document.createElement('textarea');
        textarea.innerHTML = value;
        return textarea.value;
    }

    function decodeId3Cue(text: string): LiveProgramme | null {
        try {
            const numbers = text
                .split(',')
                .map(value => Number(value.trim()))
                .filter(value =>
                    Number.isInteger(value) &&
                    value >= 0 &&
                    value <= 255
                );

            if (!numbers.length) {
                return null;
            }

            const bytes = new Uint8Array(numbers);

            let decoded = '';

            /* TG4 ID3
            The JSON itself is UTF-16LE */

            if (bytes.length >= 5 && bytes[1] === 0xff && bytes[2] === 0xfe) {
                decoded = new TextDecoder('utf-16le').decode(bytes.slice(3));
            } else {
                decoded = new TextDecoder().decode(bytes);
            }

            decoded = decoded.replace(/\0+$/, '').trim();

            if (!decoded) {
                return null;
            }

            const parsed = JSON.parse(decoded) as Record<string, unknown>;

            const metadata: LiveProgramme = {};

            for (const [key, value] of Object.entries(parsed)) {
                metadata[key] = decodeHtmlEntities(String(value ?? ''));
            }

            return metadata;

        } catch (error) {
            console.error('Failed to decode TG4 ID3:', error);
            return null;
        }
    }

    function processMetadataTrack(track: TextTrack) {
        const cues = track.activeCues;

        if (!cues) {
            return;
        }

        for (let i = 0; i < cues.length; i++) {
            const cue: any = cues[i];

            if (!cue?.text) {
                continue;
            }

            const metadata = decodeId3Cue(cue.text);

            if (!metadata) {
                continue;
            }

            // Only accept TG4 programme metadata.
            if (!metadata.scode || !metadata.pcode) {
                continue;
            }

            const programmeKey = `${metadata.scode}-${metadata.pcode}`;
            const isNewProgramme = programmeKey !== currentProgrammeKey;

            if (isNewProgramme) {
                /* console.log('*** NEW TG4 PROGRAMME ***', {
                    programmeKey,
                    scode: metadata.scode,
                    pcode: metadata.pcode,
                    series: metadata.series_title,
                    title: metadata.prog_title,
                    episodeNumber: metadata.episode_number,
                    seriesNumber: metadata.series_number
                }); */

                currentProgrammeKey = programmeKey;
                currentProgramme = metadata;

                /*  Programme transition:
                * 1. Nielsen STOP previous programme
                * 2. Establish new DVR reference
                * 3. Nielsen LOAD new programme
                */

                if (currentPeachProgramme?.key !== programmeKey) {
                    stopPeachProgramme();
                }

                /* console.log('*** PEACH METADATA DEBUG ***', {
                    programmeKey,
                    collectorReady: !!peachCollector,
                    isNewProgramme,
                    currentPeachKey: currentPeachProgramme?.key
                }); */

                const peachData = buildPeachLiveMetadata(metadata);

                if (peachData) {
                    currentPeachProgramme = {
                        key: programmeKey,
                        materialId: metadata.material_id || metadata.pcode,
                        context: peachData.context,
                        metadata: peachData.peachMetadata,
                        started: false,
                        paused: false
                    };

                    playPeachProgramme();

                    /* console.log('*** PEACH PROGRAMME STATE ***', {
                        key: currentPeachProgramme?.key,
                        materialId: currentPeachProgramme?.materialId,
                        started: currentPeachProgramme?.started,
                        paused: player?.paused?.()
                    }); */

                    /* console.log('*** PEACH AFTER PLAY ***', {
                        key: currentPeachProgramme?.key,
                        started: currentPeachProgramme?.started
                    });

                    console.log('*** LIVE PEACH PROGRAMME STORED ***', {
                        key: currentPeachProgramme.key,
                        materialId: currentPeachProgramme.materialId
                    }); */
                }

                updateNielsenMetadata(metadata);
                updateNpawMetadata(metadata);
            } else {
                //console.log('TG4 programme metadata update:', programmeKey);
            }
        }
    }

    function attachId3Track() {
        const textTracks = player.textTracks();

        for (let i = 0; i < textTracks.length; i++) {
            const track = textTracks[i];

            /* console.log('TRACK', i, {
                kind: track.kind,
                label: track.label,
                language: track.language,
                mode: track.mode,
                cues: track.cues?.length
            }); */

            if (track.kind === 'metadata' && track.label === 'Timed Metadata') {
                //console.log('*** FOUND TG4 TIMED METADATA TRACK ***');

                track.mode = 'hidden';

                track.addEventListener('cuechange', () => {
                    //console.log('*** TG4 ID3 CUE CHANGE ***');
                    processMetadataTrack(track);
                });

                processMetadataTrack(track);
                return;
            }
        }

        //console.log('Timed Metadata track not found');
    }

    function clearProgrammeMetadata() {
        currentProgramme = null;
        currentProgrammeKey = '';

        //console.log('*** CLEARED TG4 PROGRAMME METADATA ***');
    }

    async function initialiseNpaw() {
        const thisInit = initId;
        const thisPlayer = player;

        try {
            await loadNpaw();

            if (
                destroyed ||
                thisInit !== initId ||
                !thisPlayer ||
                thisPlayer !== player ||
                thisPlayer.isDisposed?.()
            ) {
                return;
            }

            const youbora = (window as any).youbora;

            if (!youbora?.adapters?.BrightcoveVideojs) {
                console.error('NPAW Youbora adapter not available');
                return;
            }

            (window as any).plugin = new youbora.Plugin({
                accountCode: 'tg4prod',
                username: 'TG4 Website',
                'content.channel': 'TG4',
                'content.isLive': true
            });

            (window as any).plugin.setAdapter(
                new youbora.adapters.BrightcoveVideojs(thisPlayer)
            );

            currentNpawProgrammeKey = '';

            if (currentProgramme) {
                updateNpawMetadata(currentProgramme);
            }

            console.log('*** NPAW INITIALISED ***');

        } catch (error) {
            console.error('NPAW initialisation failed:', error);
        }
    }

    function getProgrammeTitle(metadata: LiveProgramme): string {
        let title = metadata.series_title || '';

        const series = metadata.series_number?.trim();
        const episode = metadata.episode_number?.trim();

        const hasSeries = series && series.toUpperCase() !== 'NONE';
        const hasEpisode = episode && episode.toUpperCase() !== 'NONE';

        if (hasSeries) {
            title += ` S${series}`;
        }

        if (hasEpisode) {
            title += hasSeries ? `-E${episode}` : ` E${episode}`;
        }

        return title;
    }

    function updateNpawMetadata(metadata: LiveProgramme) {
        const plugin = (window as any).plugin;

        if (!plugin) {
            console.warn('NPAW plugin not available');
            return;
        }

        const programmeKey = `${metadata.scode}-${metadata.pcode}`;

        if (programmeKey === currentNpawProgrammeKey) {
            return;
        }

        try {
            plugin.fireStop();

            plugin.setOptions({
                'content.id': metadata.pcode,
                'content.title': getProgrammeTitle(metadata),
                'content.episodeTitle': metadata.prog_title,
                'content.season': metadata.series_number,
                'content.program': metadata.episode_number,
                'content.genre': metadata.genre,
                'content.customDimension.1': metadata.scode,
                'content.customDimension.2': metadata.pcode
            });

            plugin.getAdapter()?.fireStart();

            currentNpawProgrammeKey = programmeKey;

            /* console.log('*** NPAW METADATA UPDATED ***', {
                id: metadata.pcode,
                title: metadata.series_title,
                episodeTitle: metadata.prog_title,
                season: metadata.series_number,
                episode: metadata.episode_number,
                genre: metadata.genre,
                scode: metadata.scode,
                pcode: metadata.pcode
            }); */

        } catch (error) {
            console.error('NPAW programme update failed:', error);
        }
    }

    function updateNielsenMetadata(metadata: LiveProgramme) {
        if (!nSdkInstance) {
            console.warn('Nielsen SDK not available');
            return;
        }

        // Stop the previous Nielsen programme before loading the new one.
        if (nielsenLoaded) {
            const previousPlayhead = getNielsenPlayhead();

            if (previousPlayhead !== null) {
                //console.log('*** NIELSEN STOP ***', previousPlayhead);

                nSdkInstance.ggPM('stop', previousPlayhead);
            }
        }

        const length = metadata.full_dur_frames ? Math.round(metadata.full_dur_frames / 25) : 0;

        const airdate = metadata.start_date_time ? metadata.start_date_time.split("-").join("").replace("T", " ").split(".")[0] : '';

        /* Establish the DVR reference for this programme. ref_date is the real-world time represented by the current Brightcove DVR position. */

        if (metadata.ref_date) {
            nielsenRefUnixTime = Math.floor(Date.parse(metadata.ref_date.split('.')[0] + 'Z') / 1000);

            nielsenRefPlayerTime = Math.round(
                player.currentTime()
            );

            /* console.log('*** NIELSEN DVR REFERENCE ***', {
                refDate: metadata.ref_date,
                refUnixTime: nielsenRefUnixTime,
                refPlayerTime: nielsenRefPlayerTime
            }); */
        }

        nielsenData = {
            type: 'content',
            assetid: metadata.pcode,
            program: getProgrammeTitle(metadata),
            title: metadata.prog_title || '',
            length: length,
            airdate: airdate,
            isfullepisode: 'y',
            adloadtype: '1',
            segB: territory?.countryCode || '',
            segC: 'TG4 Player'
        };

        //console.log('*** NIELSEN METADATA UPDATED ***', nielsenData);

        nSdkInstance.ggPM('loadMetadata', nielsenData);

        nielsenLoaded = true;
        nielsenEnded = false;
        lastNielsenPlayhead = null;
    }

    function getNielsenPlayhead(): number | null {
        if (nielsenRefUnixTime === null || nielsenRefPlayerTime === null || !player) {
            return null;
        }

        const currentPlayerTime = Math.round(
            player.currentTime()
        );

        return Math.floor(nielsenRefUnixTime + (currentPlayerTime - nielsenRefPlayerTime));
    }

    function startNielsenPlayhead() {
        if (nielsenPlayheadTimer) {
            return;
        }

        nielsenPlayheadTimer = setInterval(() => {sendNielsenPlayhead();}, 1000);
    }

    function sendNielsenPlayhead() {
        if (!nielsenLoaded || nielsenEnded || !nSdkInstance || !player) {
            return;
        }

        if (player.paused()) {
            return;
        }

        const playhead = getNielsenPlayhead();

        if (playhead === null) {
            return;
        }

        if (playhead === lastNielsenPlayhead) {
            return;
        }

        lastNielsenPlayhead = playhead;

        nSdkInstance.ggPM('setPlayheadPosition', playhead);
    }

    function stopNielsenPlayhead() {
        if (nielsenPlayheadTimer) {
            clearInterval(nielsenPlayheadTimer);
            nielsenPlayheadTimer = null;
        }
    }

    function endNielsen() {
        if (!nSdkInstance || !nielsenLoaded || nielsenEnded) {
            return;
        }

        const playhead = getNielsenPlayhead();

        if (playhead !== null) {
            nSdkInstance.ggPM('end', playhead);
        }

        nielsenEnded = true;
        nielsenLoaded = false;

        //console.log('*** NIELSEN END ***', playhead);
    }

    async function initialisePlayer() {
        const thisInit = ++initId;

        if (player) {
            //console.log('Disposing previous Brightcove player:', data.channel);

            endNielsen();

            try {
                player.dispose();
            } catch (error) {
                console.error ('Error disposing previous player:', error);
            }

            player = null;
        }

        await tick();

        if (destroyed || thisInit !== initId) {
            return;
        }

        const video = videoElement;

        if (!video) {
            console.error ('Brightcove video element not found');
            return;
        }

        video.setAttribute('data-account', '1555966122001');
        video.setAttribute('data-player', 'D0RgRVjpd');
        video.setAttribute('data-embed', 'default');
        video.setAttribute('data-video-id', stream.streamId);

        if (stream.liveToken) {
            video.setAttribute('data-live-playback-token', stream.liveToken);
        } else {
            video.removeAttribute('data-live-playback-token');
        }

        await loadBrightcove();

        if (destroyed || thisInit !== initId) {
            return;
        }

        const bc = (window as any).bc;

        if (!bc) {
            console.error ('Brightcove bc() not available');
            return;
        }

        //console.log('Initialising Brightcove:', data.channel);

        // Nielsen SDK - Static Queue
        if (!nSdkInstance) {
            !function(e,n){
                function t(e){
                    return "object" == typeof e ? JSON.parse(JSON.stringify(e)) : e;
                }

                e[n] = e[n] || {
                    nlsQ: function(o,r,c){
                        var s = e.document,
                            a = s.createElement("script");

                        a.async = 1;
                        a.src = ("http:" === e.location.protocol ? "http:" : "https:")
                            + "//cdn-gl.nmrodam.com/conf/" + o + ".js#name=" + r + "&ns=" + n;

                        var i = s.getElementsByTagName("script")[0];
                        i.parentNode.insertBefore(a,i);

                        return e[n][r] = e[n][r] || {
                            g: c || {},
                            ggPM: function(o,c,s,a,i){
                                e[n][r].q = e[n][r].q || [];

                                try {
                                    var l = t([o,c,s,a,i]);
                                    e[n][r].q.push(l);
                                } catch(e) {
                                    console && console.log &&
                                        console.log("Error: Cannot register event in Nielsen SDK queue.");
                                }
                            },
                            trackEvent: function(o){
                                e[n][r].te = e[n][r].te || [];

                                try {
                                    var c = t(o);
                                    e[n][r].te.push(c);
                                } catch(e) {
                                    console && console.log &&
                                        console.log("Error: Cannot register event in Nielsen SDK queue.");
                                }
                            }
                        },
                        e[n][r];
                    }
                }
            }(window, "NOLBUNDLE");

            nSdkInstance = (window as any).NOLBUNDLE.nlsQ("PFB9C2DE1-27DD-4852-8460-20BEB7AF4C96", "TG4 Beo");
        }

        player = bc(video);

        player.ready(() => {
            if (destroyed || thisInit !== initId) {
                return;
            }
            
            /* console.log('Brightcove player ready:', data.channel);
            console.log('ALL TEXT TRACKS:', player.textTracks()); */

            void initialisePeach();

            clearProgrammeMetadata();
            initialiseNpaw();
            attachId3Track();
            startNielsenPlayhead();

            player.on('playing', () => {
                playPeachProgramme();
            });

            player.on('pause', () => {
                pausePeachProgramme();
            });

            startPeachHeartbeat();

            player.on('seeking', () => {
                //console.log('*** DVR SEEKING — CLEARING PROGRAMME METADATA ***');
                currentProgramme = null;
                currentProgrammeKey = '';
            });

            player.on('seeked', () => {
                seekPeachProgramme();
            });

            player.on('loadedmetadata', () => {
                //console.log('Live stream loadedmetadata');
                attachId3Track();
                const textTracks = player.textTracks();
                //console.log('Text tracks:', textTracks);

                for (let i = 0; i < textTracks.length; i++) {
                    const track = textTracks[i];

                    /* console.log('Text track:', {
                        index: i,
                        kind: track.kind,
                        label: track.label,
                        language: track.language,
                        mode: track.mode
                    }); */

                    track.addEventListener('cuechange', () => {
                        /* console.log('Cue change:', {
                            kind: track.kind,
                            label: track.label,
                            activeCues: track.activeCues
                        }); */
                    });
                }
            });

            player.on('metadata', (event: any) => {
                //console.log('ID3 metadata event:', event);
            });

            player.on('cuechange', (event: any) => {
                //console.log('Cue change:', event);
            });

            if (data.channel !== 'TG4PLUSONE') {
                return;
            }

            const liveTracker = player.liveTracker;

            if (!liveTracker) {
                console.error ('Brightcove LiveTracker not available');
                return;
            }

            const checkLiveTracker = () => {
                const liveCurrentTime = liveTracker.liveCurrentTime();
                const seekableStart = liveTracker.seekableStart();
                const seekableEnd = liveTracker.seekableEnd();

                /* console.log(
                    'LiveTracker values:',
                    {
                        liveCurrentTime,
                        seekableStart,
                        seekableEnd
                    }
                ); */

                if (liveCurrentTime === 0 || seekableEnd === 0) {
                    setTimeout(checkLiveTracker, 500);
                    return;
                }

                const offsetSeconds = stream.offsetSeconds ?? 3600;
                const targetTime = liveCurrentTime - offsetSeconds;

                if (targetTime < seekableStart || targetTime > seekableEnd) {
                    console.error ('TG4+1 target is outside seekable range');
                    return;
                }

                //console.log('TG4+1 waiting for player to start before seeking:', targetTime);

                const seekToOffset = () => {
                    //console.log('Seeking TG4+1 to:', targetTime);
                    player.currentTime(targetTime);
                };

                //player.one('playing', seekToOffset);
                player.one('loadedmetadata', seekToOffset);
            };

            checkLiveTracker();
        });

        player.on('error', () => {
            console.error ('Brightcove error:', player.error());
        });
    }

    let lastStreamKey = '';

    $effect(() => {
        const channel = data.channel;

        const selectedStream = liveStreams.find(
            (item: any) => item.stream === channel
        );

        if (!selectedStream?.streamId) {
            return;
        }

        stream = selectedStream;
    });

    $effect(() => {
        const channel = data.channel;
        const streamId = stream?.streamId;

        if (!channel || !streamId) {
            return;
        }

        const streamKey = `${channel}-${streamId}`;

        if (streamKey === lastStreamKey) {
            return;
        }

        lastStreamKey = streamKey;

        initialisePlayer();
    });

    onDestroy(() => {
        destroyed = true;
        initId++;

        if (peachHeartbeatTimer) {
            clearInterval(peachHeartbeatTimer);
            peachHeartbeatTimer = null;
        }

        // Stop PEACH tracking for the current programme
        stopPeachProgramme();

        stopNielsenPlayhead();
        endNielsen();

        if (player) {
            //console.log('Disposing Brightcove player');

            try {
                player.dispose();
            } catch (error) {
                console.error ('Error disposing Brightcove player:', error);
            }

            player = null;
        }

        videoElement = null;
    });

    //console.log('Live Data:', data);
</script>

<Seo
    title={data.seo.title}
    description={data.seo.description}
    canonicalUrl={data.seo.canonicalUrl}
    lang={data.lang}
    alternateGaUrl={data.seo.alternateGaUrl}
    alternateEnUrl={data.seo.alternateEnUrl}
/>

<StructuredData schema={data.schema} />

<section class="live-page">
    <LiveCarousel
        rail={{
            type: 'LIVE',
            items: liveStreams.map((stream: any) => ({
                type: 'LIVE_STREAM',
                stream
            }))
        }}
        isIrish={data.lang === 'ga'}
        showNext={false}
    />

    <div class="player-container">
        {#if stream?.streamId}
            {#key data.channel + '-' + stream.streamId}
                <video-js
                    bind:this={videoElement}
                    id="tg4-live-player"
                    class="video-js vjs-big-play-centered"
                    controls
                    preload="auto"
                    autoplay
                    playsinline
                ></video-js>
            {/key}
        {/if}
    </div>

    <section class="episodes">
        {#if currentProgramme}
            <div class="live-programme">
                <h1>{currentProgramme.series_title}</h1>

                {#if currentProgramme.prog_title && currentProgramme.prog_title !== 'NONE'}
                    <h2>{currentProgramme.prog_title}</h2>
                {/if}

                <!-- <p>{currentProgramme.scode} / {currentProgramme.pcode}</p> -->

                <p>
                    {#if currentProgramme.series_number}
                        S{currentProgramme.series_number}
                    {/if}
                    {#if currentProgramme.episode_number}
                        E{currentProgramme.episode_number}
                    {/if}
                </p>
            </div>
        {/if}
    </section>
</section>

<style>
.live-page {
    max-width: var(--page-width);
    margin: 0 auto;
    background-color: var(--genre-background);
}

.player-container :global(.video-js),
.player-container :global(.vjs-tech) {
    width: 100%;
    height: 100%;
}

.live-programme {
    max-width: var(--page-width);
    margin: 0 auto;
}
</style>