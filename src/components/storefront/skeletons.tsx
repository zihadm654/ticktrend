/** Catalog/product page placeholder: heading bar plus a grid of card skeletons. */
export function ListingSkeleton({ title = true, count = 8 }: { title?: boolean; count?: number }) {
  return (
    <div className="store-width loading-page" role="status" aria-label="Loading watches">
      {title && <div className="loading-title" />}
      <div className="product-grid">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="card-skeleton">
            <div className="loading-image" />
            <div className="loading-plate">
              <div className="loading-line" />
              <div className="loading-line short" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Homepage placeholder while the configured sections load. */
export function HomeSkeleton() {
  return (
    <div className="store-width home-page" role="status" aria-label="Loading store">
      <section className="hero" aria-hidden>
        <div className="hero-slide">
          <div className="hero-copy">
            <div className="loading-title" />
            <div className="loading-line" />
            <div className="loading-line short" />
          </div>
        </div>
      </section>
      <div className="loading-page">
        <div className="product-grid">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="card-skeleton">
              <div className="loading-image" />
              <div className="loading-plate">
                <div className="loading-line" />
                <div className="loading-line short" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Product strip placeholder for streamed homepage/related sections. */
export function SectionSkeleton({
  label = "Loading watches",
  count = 4,
}: {
  label?: string;
  count?: number;
}) {
  return (
    <section className="section" role="status" aria-label={label}>
      <div className="loading-title" />
      <div className="product-grid">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="card-skeleton">
            <div className="loading-image" />
            <div className="loading-plate">
              <div className="loading-line" />
              <div className="loading-line short" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Product reviews placeholder while the review query streams in. */
export function ReviewsSkeleton() {
  return (
    <section className="section" role="status" aria-label="Loading customer reviews">
      <div className="loading-title" />
      <div className="loading-line" />
      <div className="loading-line" />
      <div className="loading-line short" />
    </section>
  );
}

/** Simple text page placeholder (brands, static page, confirmation). */
export function TextPageSkeleton() {
  return (
    <div className="store-width loading-page" role="status" aria-label="Loading page">
      <div className="loading-title" />
      <div className="loading-line" />
      <div className="loading-line" />
      <div className="loading-line short" />
    </div>
  );
}

/** Plain GET search form used before the interactive autosuggest component is ready. */
export function SearchFormFallback() {
  return (
    <div className="store-width search-page-form">
      <form className="page-search" action="/search" role="search">
        <input
          type="search"
          name="q"
          placeholder="Search watches, brands…"
          aria-label="Search watches"
        />
        <button className="button primary" type="submit">
          Search
        </button>
      </form>
    </div>
  );
}
