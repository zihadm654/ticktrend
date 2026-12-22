import { Fragment, Suspense } from "react";
import { io } from "next/cache";
import Link from "next/link";
import { ugcRel } from "@/lib/demo/links";
import {
  ArrowRight,
  ArrowUpRight,
  MessageCircle,
  Phone,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { getBanners, getNavigation, getSections, queryCatalog } from "@/lib/catalog/cached";
import { storeConfig } from "../../../store.config";
import { RecentlyViewed } from "./recently-viewed";
import type { homepageSections } from "@/db/schema";
import { StoreCarousel } from "./carousel";
import { ProductCard } from "./product-card";
import { IntentLink } from "./intent-link";
import { Media } from "./media";
import { SectionHead } from "./ui";
import { SectionSkeleton } from "./skeletons";
import { shop, shopIcons } from "./shell";

/*
 * Homepage sections render in the order set in Admin → Homepage.
 * Each `type` below maps to one renderer; see CONTRIBUTING.md "Add a homepage
 * section type" to add another.
 */
type Section = typeof homepageSections.$inferSelect;
const valueIcons = {
  "shield-check": ShieldCheck,
  phone: Phone,
  truck: Truck,
  "message-circle": MessageCircle,
};

type NavData = Awaited<ReturnType<typeof getNavigation>>;
type BannerData = Awaited<ReturnType<typeof getBanners>>;

async function ProductCarouselSection({ section: s, nav }: { section: Section; nav: NavData }) {
  const source = s.config.source;
  const collection = nav.collections.find((c) => c.id === s.config.collectionId);
  if (source === "collection" && !collection) return null;
  const raw =
    source === "deals" ? { deal: true, sort: "discount" } : source === "new" ? { new: true } : {};
  const result = await queryCatalog(raw, {
    featured: source === "featured",
    scope: source === "collection" ? collection?.filterJson : undefined,
    limit: Math.min(Math.max(s.config.limit ?? 8, 1), 24),
  });
  if (!result.items.length) return null;
  const href =
    source === "collection"
      ? `/c/${collection!.slug}`
      : source === "deals"
        ? "/products?deal=true&sort=discount"
        : source === "new"
          ? "/products?new=true"
          : "/products";
  return (
    <section className="section">
      <SectionHead title={s.title ?? "Watches"} description={s.subtitle} href={href} />
      <StoreCarousel label={s.title ?? "Watches"}>
        {result.items.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </StoreCarousel>
    </section>
  );
}

function HomeSection({
  section: s,
  banners,
  nav,
}: {
  section: Section;
  banners: BannerData;
  nav?: NavData;
}) {
  if (s.type === "hero") {
    const heroes = banners.filter((b) => b.placement === "hero");
    if (!heroes.length) return <FallbackHero />;
    return (
      <section className="hero" aria-label="Featured">
        <StoreCarousel hero label="Featured collections">
          {heroes.map((b, index) => (
            <div className="hero-slide" key={b.id}>
              <div className="hero-copy">
                {index === 0 ? <h1>{b.title}</h1> : <h2>{b.title}</h2>}
                {b.subtitle && <p>{b.subtitle}</p>}
                <div className="hero-actions">
                  {b.href && (
                    <IntentLink className="button primary lg" href={b.href} rel={ugcRel(b.href)}>
                      {b.ctaLabel ?? "Shop now"} <ArrowRight size={18} aria-hidden />
                    </IntentLink>
                  )}
                  <Link className="button lg" href="/products">
                    All watches
                  </Link>
                </div>
              </div>
              <Media
                className="hero-media"
                priority={index === 0}
                src={b.imageUrl}
                alt={b.title ?? "Watch collection"}
                sizes="(max-width: 800px) 100vw, 55vw"
              />
            </div>
          ))}
        </StoreCarousel>
      </section>
    );
  }

  if (s.type === "value_props")
    return (
      <section className="trust-row" aria-label={s.title ?? "Why shop with us"}>
        {s.config.items?.map((item) => {
          const Icon = valueIcons[item.icon as keyof typeof valueIcons] ?? ShieldCheck;
          return (
            <div className="trust-item" key={item.title}>
              <span className="icon-tile">
                <Icon size={18} strokeWidth={1.7} aria-hidden />
              </span>
              <div>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </div>
            </div>
          );
        })}
      </section>
    );

  if (s.type === "category_tiles")
    return (
      <section className="section">
        <SectionHead title={s.title ?? "Shop by category"} description={s.subtitle} />
        <div className="category-grid">
          {s.config.tiles?.map((tile) => (
            <IntentLink key={tile.href} href={tile.href} rel={ugcRel(tile.href)} transitionTypes={["nav-forward"]} className="category-tile">
              <Media src={tile.imageUrl} alt="" sizes="(max-width: 700px) 50vw, 25vw" />
              <span className="category-tile-label">
                {tile.title}
                <span className="arrow-chip" aria-hidden>
                  <ArrowUpRight size={16} />
                </span>
              </span>
            </IntentLink>
          ))}
        </div>
      </section>
    );

  if (s.type === "product_carousel") {
    if (!nav) return null;
    return (
      <Suspense fallback={<SectionSkeleton label="Loading watches" />}>
        <ProductCarouselSection section={s} nav={nav} />
      </Suspense>
    );
  }

  if (s.type === "brand_strip") {
    const featured = nav?.brands.filter((b) => b.isFeatured) ?? [];
    if (!featured.length) return null;
    return (
      <section className="section">
        <SectionHead
          title={s.title ?? "Watch houses"}
          description={s.subtitle}
          href="/brands"
          linkLabel="All brands"
        />
        <div className="brand-row">
          {featured.map((b) => (
            <IntentLink key={b.id} href={`/brands/${b.slug}`} className="brand-tile">
              <Media src={b.logoUrl} alt={b.name} sizes="200px" />
            </IntentLink>
          ))}
        </div>
      </section>
    );
  }

  if (s.type === "event_cards") {
    const events = banners.filter((b) => b.placement === "event_card");
    if (!events.length) return null;
    return (
      <section className="section">
        <SectionHead title={s.title ?? "Sales & events"} description={s.subtitle} />
        <div className="event-grid">
          {events.map((b) => (
            <IntentLink key={b.id} href={b.href ?? "/products"} rel={ugcRel(b.href)} className="event-card">
              <Media src={b.imageUrl} alt="" sizes="(max-width: 700px) 100vw, 50vw" />
              <span className="event-card-copy">
                <strong>{b.title}</strong>
                {b.subtitle && <span>{b.subtitle}</span>}
              </span>
            </IntentLink>
          ))}
        </div>
      </section>
    );
  }

  if (s.type === "collection_banner") {
    const c = nav?.collections.find((c) => c.id === s.config.collectionId);
    if (!c) return null;
    return (
      <section className="feature-banner">
        <div className="feature-banner-copy">
          <h2>{s.title ?? c.name}</h2>
          {(s.subtitle ?? c.description) && <p>{s.subtitle ?? c.description}</p>}
          <IntentLink href={`/c/${c.slug}`} className="button light lg">
            {s.config.ctaLabel ?? `Shop ${c.name}`} <ArrowRight size={18} aria-hidden />
          </IntentLink>
        </div>
        <Media
          className="feature-banner-media"
          src={s.config.imageUrl ?? c.heroImageUrl}
          alt=""
          sizes="(max-width: 800px) 100vw, 50vw"
        />
      </section>
    );
  }
  return null;
}

/** Phones only: a row of round shortcuts under the hero, like an app's category strip. */
function PhoneShortcuts() {
  return (
    <nav className="phone-shortcuts" aria-label="Shop by">
      {shop.map((link) => {
        const Icon = shopIcons[link.key];
        return (
          <IntentLink key={link.key} href={link.href} transitionTypes={["nav-forward"]} className="phone-shortcut" data-tone={link.key === "deals" ? "deal" : undefined}>
            <span aria-hidden>
              <Icon size={22} strokeWidth={1.6} />
            </span>
            {link.key === "all" ? "All" : link.key === "new" ? "New" : link.name}
          </IntentLink>
        );
      })}
    </nav>
  );
}

function FallbackHero() {
  return (
    <section className="hero">
      <div className="hero-slide">
        <div className="hero-copy">
          <h1>Find your next watch</h1>
          <div className="hero-actions">
            <Link href="/products" className="button primary lg">
              Browse watches <ArrowRight size={18} aria-hidden />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

const navSections = new Set<Section["type"]>([
  "product_carousel",
  "brand_strip",
  "collection_banner",
]);

async function NavSection({
  section,
  banners,
  nav,
}: {
  section: Section;
  banners: BannerData;
  nav: Promise<NavData>;
}) {
  return <HomeSection section={section} banners={banners} nav={await nav} />;
}

export async function Homepage() {
  await io();
  // Start navigation in parallel, but let hero and static sections render
  // without waiting for it; nav-dependent sections stream in their own boundaries.
  const nav = getNavigation();
  const [sections, banners] = await Promise.all([getSections(), getBanners()]);
  const heroId = sections.find((s) => s.type === "hero")?.id;
  return (
    <div className="store-width home-page">
      {heroId ? null : <FallbackHero />}
      {heroId ? null : <PhoneShortcuts />}
      {sections.map((section) => (
        <Fragment key={section.id}>
          {navSections.has(section.type) ? (
            <Suspense fallback={<SectionSkeleton label="Loading watches" />}>
              <NavSection section={section} banners={banners} nav={nav} />
            </Suspense>
          ) : (
            <HomeSection section={section} banners={banners} />
          )}
          {section.id === heroId && <PhoneShortcuts />}
        </Fragment>
      ))}
      {storeConfig.features.recentlyViewed && <RecentlyViewed />}
    </div>
  );
}
