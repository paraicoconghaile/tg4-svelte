<script lang="ts">
    import { withBase } from '$lib/utils/paths';
    import { loadPeachUser } from '$lib/sso/peach';
    import { invalidateAll } from '$app/navigation';

    let { data } = $props();

    const isIrish = $derived(data.lang === 'ga');

    let deletingHistoryId = $state<string | number | null>(null);
    let deleteError = $state('');

    async function removeHistory(videoId: string | number) {
        if (deletingHistoryId !== null) return;

        const confirmed = window.confirm(
            isIrish
                ? 'An bhfuil tú cinnte gur mian leat an clár seo a bhaint de do stair féachana?'
                : 'Are you sure you want to remove this programme from your viewing history?'
        );

        if (!confirmed) return;

        deletingHistoryId = videoId;
        deleteError = '';

        try {
            const pu = await loadPeachUser();

            // Peach requires the original Brightcove ID without the BC- prefix.
            const mediaId = String(videoId).replace(/^BC-/, '');

            const response = await pu.deleteMediaHistory(mediaId);

            console.log('*** DELETE HISTORY RESPONSE ***', response);

            if (
                typeof response?.status === 'number' &&
                (response.status < 200 || response.status >= 300)
            ) {
                throw new Error(`Delete failed: ${response.status}`);
            }

            await invalidateAll();

        } catch (error) {
            console.error('*** DELETE HISTORY ERROR ***', error);

            deleteError = isIrish
                ? 'Níorbh fhéidir an clár a bhaint de do stair féachana. Bain triail eile as.'
                : 'Unable to remove programme from viewing history. Please try again.';

        } finally {
            deletingHistoryId = null;
        }
    }
</script>

<svelte:head>
    <title>{isIrish ? 'Stair' : 'History'} | TG4</title>
</svelte:head>

<section class="account-page-content">
    <div class="bookmarks">
        <p class="frmTitle">{isIrish ? 'Stair' : 'History'}</p>

        {#if deleteError}<p class="delete-error" role="alert">{deleteError}</p>{/if}

        {#if data.error}
            <p class="message">{data.error}</p>
        {:else if data.history?.length}
            <div class="bookmarks-grid">
                {#each data.history as history}
                    <div class="history-item">
                        <a class="bookmark-card" href={withBase(`/${data.lang}/player/${history.vid}?startAt=${history.playbackLastPosition ?? 0}`)}>
                            <div class="history-card-image">
                                <img src={history?.image?.large
                                            ?? history?.image?.original
                                            ?? history?.poster}
                                    alt={history?.displayTitle ?? history?.displayName}
                                    loading="lazy"
                                    onerror={(e) => {
                                        const img = e.currentTarget as HTMLImageElement;

                                        if (!img.dataset.fallback) {
                                            img.dataset.fallback = 'true';
                                            img.src = 'https://res.cloudinary.com/tg4/image/upload/w_700,h_395,g_faces,c_fill,f_auto,q_auto/000000.jpg';
                                        }
                                    }}
                                />

                                {#if history.playbackProgress > 0}
                                    <div class="playback-progress">
                                        <div
                                            class="playback-progress-fill"
                                            style={`width: ${Math.min(100, Math.max(0, history.playbackProgress * 100))}%`}
                                        ></div>
                                    </div>
                                {/if}
                            </div>
                            {#if history.seriesTitle === history.displayTitle}
                                <h3>{history.seriesTitle}</h3>
                                <p>
                                {#if history.seasonNumber}
                                    S{history.seasonNumber}
                                {/if}
                                {#if history.episodeNumber}
                                    E{history.episodeNumber}
                                {/if}</p>
                            {:else}
                                <h3>{history.seriesTitle}</h3>
                                <p>
                                {#if history.seasonNumber}
                                    S{history.seasonNumber}
                                {/if}
                                {#if history.episodeNumber}
                                    E{history.episodeNumber}
                                {/if}
                                {#if history.displayTitle}
                                    : {history.displayTitle}
                                {/if}</p>
                            {/if}
                        </a>
                        <button
                            type="button"
                            class="history-remove"
                            title={isIrish ? 'Bain den stair féachana' : 'Remove from viewing history'}
                            aria-label={isIrish ? 'Bain den stair féachana' : 'Remove from viewing history'}
                            disabled={deletingHistoryId !== null}
                            onclick={() => removeHistory(history.vid)}
                        >
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="20"
                                height="20"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M3 6h18" />
                                <path d="M19 6v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6" />
                                <path d="M8 6V3h8v3" />
                                <path d="M10 10v7" />
                                <path d="M14 10v7" />
                            </svg>
                        </button>
                    </div>
                {/each}
            </div>
        {:else}
            <p class="message">{isIrish ? 'Níl aon stair féachana agat fós.' : 'You have no viewing history yet.'}</p>
        {/if}
    </div>
</section>

<style>
.bookmarks {
    width: 100%;
}

.bookmarks-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
}

.bookmark-card {
    display: block;
    text-decoration: none;
    color: var(--text-primary);
}

.bookmark-card img  {
    width: 100%;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    border-radius: 0px;
}

.bookmark-card h3 {
    margin-top: 12px;
    font-size: 1.1rem;
}

.bookmark-card p {
    margin-top: -15px;
}

.history-item {
    position: relative;
    min-width: 0;
}

.history-remove {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 2;
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.75);
    color: #fff;
    border: none;
    border-radius: 50%;
    cursor: pointer;
    transition: background 0.2s ease;
}

.history-remove:hover {
    background: #ff126c;
}

.history-remove:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 2px;
}

.history-remove:disabled {
    opacity: 0.5;
    cursor: wait;
}

.history-remove:disabled:hover {
    background: rgba(0, 0, 0, 0.75);
}

.delete-error {
    color: var(--text-primary);
    border-left: 3px solid #ff126c;
    padding: 12px;
    margin-bottom: 16px;
}

.history-card-image {
    position: relative;
    width: 100%;
    overflow: hidden;
}

.history-card-image img {
    display: block;
    width: 100%;
    height: auto;
}

.playback-progress {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 100%;
    height: 4px;
    background: rgba(255, 255, 255, 0.45);
}

.playback-progress-fill {
    height: 100%;
    background: #ff126c;
}

@media(max-width:1000px){
    .bookmarks-grid {
        grid-template-columns: repeat(3,1fr);
    }
}

@media(max-width:700px){
    .bookmarks-grid {
        grid-template-columns: repeat(2,1fr);
    }
}

@media(max-width:450px){
    .bookmarks-grid {
        grid-template-columns: 1fr;
    }
}
</style>

<!-- <pre>
    {JSON.stringify(data, null, 2)}
</pre> -->