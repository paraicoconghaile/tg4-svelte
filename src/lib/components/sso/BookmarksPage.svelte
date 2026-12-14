<script lang="ts">
    import { withBase } from '$lib/utils/paths';
    import { loadPeachUser } from '$lib/sso/peach';
    import { invalidateAll } from '$app/navigation';

    let { data } = $props();
    
    const isIrish = $derived(data.lang === 'ga');

    let deletingBookmarkId = $state<string | number | null>(null);
    let deleteError = $state('');

    async function removeBookmark(bookmarkId: string | number) {
        if (deletingBookmarkId !== null) return;

        const confirmed = window.confirm(
            isIrish
                ? 'An bhfuil tú cinnte gur mian leat an leabharmharc seo a bhaint?'
                : 'Are you sure you want to remove this bookmark?'
        );

        if (!confirmed) return;

        deletingBookmarkId = bookmarkId;
        deleteError = '';

        try {
            const pu = await loadPeachUser();

            const response = await pu.deleteBookmark(
                'watch_later',
                bookmarkId
            );

            console.log('*** DELETE BOOKMARK RESPONSE ***', response);

            if (
                typeof response?.status === 'number' &&
                (response.status < 200 || response.status >= 300)
            ) {
                throw new Error(`Delete failed: ${response.status}`);
            }

            await invalidateAll();

        } catch (error) {
            console.error('*** DELETE BOOKMARK ERROR ***', error);

            deleteError = isIrish
                ? 'Níorbh fhéidir an leabharmharc a bhaint. Bain triail eile as.'
                : 'Unable to remove bookmark. Please try again.';

        } finally {
            deletingBookmarkId = null;
        }
    }
</script>

<svelte:head>
    <title>{isIrish ? 'Mo Leabharmharcanna' : 'My Bookmarks'} | TG4</title>
</svelte:head>

<section class="account-page-content">
    <div class="bookmarks">
        <p class="frmTitle">{isIrish ? 'Mo Leabharmharcanna' : 'My Bookmarks'}</p>

        {#if deleteError}
            <p class="delete-error" role="alert">{deleteError}</p>
        {/if}

        {#if data.error}
            <p class="message">{data.error}</p>
        {:else if data.bookmarks?.length}
            <div class="bookmarks-grid">
                {#each data.bookmarks as bookmark (bookmark.bookmarkId)}
                    <div class="bookmark-item">
                        {#if bookmark.type === 'SERIES' && bookmark.series}
                            <a class="bookmark-card" href={withBase(`/${data.lang}/player/${bookmark.series.slug}`)}>
                                <img
                                    src={bookmark.series.mainImage?.large
                                        ?? bookmark.series.mainImage?.original
                                        ?? bookmark.series.poster}
                                    alt={bookmark.series.name ?? ''}
                                    loading="lazy"
                                    onerror={(e) => {
                                        const img = e.currentTarget as HTMLImageElement;

                                        if (!img.dataset.fallback) {
                                            img.dataset.fallback = 'true';
                                            img.src = 'https://res.cloudinary.com/tg4/image/upload/w_700,h_395,g_faces,c_fill,f_auto,q_auto/000000.jpg';
                                        }
                                    }}
                                />
                                {#if bookmark.series.name}
                                    <h3>{bookmark.series.name}</h3>
                                {/if}
                            </a>
                        {:else if bookmark.type === 'VIDEO' && bookmark.video}
                            <a class="bookmark-card" href={withBase(`/${data.lang}/player/${bookmark.video.vid}`)}>
                                <img
                                    src={bookmark.video.image?.large
                                        ?? bookmark.video.image?.original
                                        ?? bookmark.video.poster}
                                    alt={bookmark.video.displayTitle ?? ''}
                                    loading="lazy"
                                    onerror={(e) => {
                                        const img = e.currentTarget as HTMLImageElement;

                                        if (!img.dataset.fallback) {
                                            img.dataset.fallback = 'true';
                                            img.src = 'https://res.cloudinary.com/tg4/image/upload/w_700,h_395,g_faces,c_fill,f_auto,q_auto/000000.jpg';
                                        }
                                    }}
                                />
                                {#if bookmark.video.seriesTitle === bookmark.video.displayTitle}
                                    <h3>{bookmark.video.seriesTitle}</h3>
                                    <p>
                                    {#if bookmark.video.seasonNumber}
                                        S{bookmark.video.seasonNumber}
                                    {/if}
                                    {#if bookmark.video.episodeNumber}
                                        E{bookmark.video.episodeNumber}
                                    {/if}</p>
                                {:else}
                                    <h3>{bookmark.video.seriesTitle}</h3>
                                    <p>
                                    {#if bookmark.video.seasonNumber}
                                        S{bookmark.video.seasonNumber}
                                    {/if}
                                    {#if bookmark.video.episodeNumber}
                                        E{bookmark.video.episodeNumber}
                                    {/if}
                                    {#if bookmark.video.displayTitle}
                                        : {bookmark.video.displayTitle}
                                    {/if}</p>
                                {/if}
                            </a>
                        {/if}
                        <button type="button" class="bookmark-remove" title={isIrish ? 'Scrios leabharmharc' : 'Remove bookmark'} aria-label={isIrish ? 'Scrios leabharmharc' : 'Remove bookmark'} disabled={deletingBookmarkId !== null} onclick={() => removeBookmark(bookmark.bookmarkId)}>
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
            <div class="bookmarks-pagination">
                {#if data.page > 1}
                    <a href={`?page=${data.page - 1}`} class="pagination-link">
                        {isIrish ? 'Roimhe Seo' : 'Previous'}
                    </a>
                {/if}

                <span>
                    {isIrish ? 'Leathanach' : 'Page'} {data.page}
                </span>

                {#if data.hasMore}
                    <a href={`?page=${data.page + 1}`} class="pagination-link">
                        {isIrish ? 'Ar Aghaidh' : 'Next'}
                    </a>
                {/if}
            </div>
        {:else}
            <p class="message">{isIrish ? 'Níl aon leabharmharcanna agat fós.' : 'You have no bookmarks yet.'}</p>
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

.bookmark-item {
    position: relative;
    min-width: 0;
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

.bookmark-remove {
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

.bookmark-remove:hover {
    background: #ff126c;
}

.bookmark-remove:focus-visible {
    outline: 2px solid #fff;
    outline-offset: 2px;
}

.bookmark-remove:disabled {
    opacity: 0.5;
    cursor: wait;
}

.bookmark-remove:disabled:hover {
    background: rgba(0, 0, 0, 0.75);
}

.delete-error {
    color: var(--text-primary);
    border-left: 3px solid #ff126c;
    padding: 12px;
    margin-bottom: 16px;
}

.bookmarks-pagination {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 24px;
    margin-top: 32px;
}

.pagination-link {
    color: var(--text-primary);
    text-decoration: none;
    padding: 10px 16px;
    border: 1px solid var(--text-primary);
}

.pagination-link:hover {
    opacity: 0.7;
}

@media(max-width:1000px){
    .bookmarks-grid {
        grid-template-columns: repeat(3,1fr);
    }
}

@media(max-width:900px){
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