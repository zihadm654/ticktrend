import Link from "next/link";
import {
  ArrowUpRight,
  BadgePercent,
  ChevronDown,
  Layers,
  LayoutGrid,
  Mail,
  MapPin,
  Mars,
  Phone,
  Sparkles,
  Truck,
  Venus,
  VenusAndMars,
} from "lucide-react";
import { MessageCircle, Camera, Video, Music2 } from "./icons";
import { storeConfig as config } from "../../../store.config";
import { getNavigation, getBanners, getBrandSpotlights } from "@/lib/catalog/cached";
import { Announcement, HeaderActions, Newsletter, SearchForm } from "./shell-controls";
import {
  BrandMenu,
  DesktopNavigation,
  MobileBrandLinks,
  MobileCollectionLinks,
  MobileMenu,
  type BrandMenuItem,
  type CollectionLink,
  type ShopLink,
} from "./nav";
import { Media } from "./media";
import { AppBarBack, AppBarTitle, NavProgress } from "./app-shell";
import { Suspense } from "react";
import { io } from "next/cache";
import { ugcRel } from "@/lib/demo/links";
import { IntentLink } from "./intent-link";
export const whatsappHref = config.contact.whatsapp
  ? `https://wa.me/${config.contact.whatsapp.replace(/\D/g, "")}`
  : null;
const tel = `tel:${config.contact.phone.replace(/\s/g, "")}`;
const paymentNames = Object.entries(config.checkout.paymentMethods)
  .filter(([, method]) => method.enabled)
  .map(([key, method]) => ("label" in method ? method.label : key === "bkash" ? "bKash" : "Nagad"));

function Logo({ className = "store-logo" }: { className?: string }) {
  return (
    <Link href="/" className={className}>
      {config.store.logo ? <Media src={config.store.logo} alt={config.store.name} sizes="200px" /> : config.store.name}
    </Link>
  );
}

// Values from a "use client" module arrive here as references, so the server panel keeps its own map.
export const shopIcons = {
  all: LayoutGrid,
  men: Mars,
  women: Venus,
  unisex: VenusAndMars,
  new: Sparkles,
  deals: BadgePercent,
};
export const shop: ShopLink[] = [
  { key: "all", name: "All watches", href: "/products", hint: "Everything in store" },
  { key: "men", name: "Men", href: "/products?gender=men", hint: "Watches for him" },
  { key: "women", name: "Women", href: "/products?gender=women", hint: "Watches for her" },
  { key: "unisex", name: "Unisex", href: "/products?gender=unisex", hint: "Made for anyone" },
  { key: "new", name: "New arrivals", href: "/products?new=true", hint: "Just landed" },
  { key: "deals", name: "Deals", href: "/products?deal=true&sort=discount", hint: "Marked down now" },
];

type Nav = Awaited<ReturnType<typeof getNavigation>>;
function collectionLinks(nav: Nav): CollectionLink[] {
  return nav.collections
    .filter((c) => !["men", "women", "unisex", "deals"].includes(c.slug))
    .map((c) => ({ name: c.name, href: `/c/${c.slug}`, image: c.heroImageUrl, hint: c.description }));
}
function brandMenuItems(
  nav: Nav,
  spotlights: Awaited<ReturnType<typeof getBrandSpotlights>>,
): BrandMenuItem[] {
  return nav.brands.map((b) => {
    const product = spotlights.get(b.id);
    return {
      id: b.id,
      name: b.name,
      href: `/brands/${b.slug}`,
      type: b.brandType,
      isFeatured: b.isFeatured,
      spotlight: product && { name: product.name, href: `/products/${product.slug}`, imageUrl: product.imageUrl },
    };
  });
}

/** Desktop "Shop" mega panel: admin-style white cards on a grey panel. Server-rendered, no JS. */
function ShopMenu({ collections }: { collections: CollectionLink[] }) {
  const promos = collections.filter((c) => c.image).slice(0, 2);
  return (
    <div className="nav-panel shop-panel" data-promos={promos.length}>
      <div className="nav-card">
        <div className="nav-card-head">
          <p>Shop by</p>
        </div>
        <div className="nav-list">
          {shop.map((link) => {
            const Icon = shopIcons[link.key];
            return (
              <IntentLink key={link.key} href={link.href} className="nav-row">
                <span className="icon-tile" data-tone={link.key === "deals" ? "deal" : undefined} aria-hidden>
                  <Icon size={17} />
                </span>
                <span className="nav-row-copy">
                  <strong>{link.name}</strong>
                  <small>{link.hint}</small>
                </span>
              </IntentLink>
            );
          })}
        </div>
      </div>
      {collections.length > 0 && (
        <div className="nav-card">
          <div className="nav-card-head">
            <p>
              Collections <span className="count-pill">{collections.length}</span>
            </p>
          </div>
          <div className="nav-list">
            {collections.map((c) => (
              <IntentLink key={c.href} href={c.href} className="nav-row">
                <span className="icon-tile" aria-hidden>
                  {c.image ? <Media src={c.image} alt="" sizes="48px" /> : <Layers size={17} />}
                </span>
                <span className="nav-row-copy">
                  <strong>{c.name}</strong>
                  {c.hint && <small>{c.hint}</small>}
                </span>
              </IntentLink>
            ))}
          </div>
        </div>
      )}
      {promos.map((c) => (
        <IntentLink key={c.href} href={c.href} className="nav-promo">
          <Media src={c.image!} alt="" sizes="360px" />
          <span className="nav-feature-caption">
            <span>
              <small>Collection</small>
              <strong>{c.name}</strong>
            </span>
            <span className="arrow-chip" aria-hidden>
              <ArrowUpRight size={16} />
            </span>
          </span>
        </IntentLink>
      ))}
    </div>
  );
}

async function HeaderAnnouncement() {
  await io();
  if (!config.announcementBar.enabled) return null;
  const banners = await getBanners();
  const messages = banners
    .filter((b) => b.placement === "announcement")
    .map((b) => ({ title: b.title, href: b.href, rel: ugcRel(b.href) }));
  return messages.length ? <Announcement messages={messages} /> : null;
}

async function MobileCollections() {
  await io();
  const nav = await getNavigation();
  return <MobileCollectionLinks collections={collectionLinks(nav)} />;
}

async function MobileBrands() {
  await io();
  const nav = await getNavigation();
  return <MobileBrandLinks brands={nav.brands.map((b) => ({ id: b.id, name: b.name, href: `/brands/${b.slug}` }))} />;
}

async function ShopPanel() {
  await io();
  const nav = await getNavigation();
  return <ShopMenu collections={collectionLinks(nav)} />;
}

async function BrandPanel() {
  await io();
  const [nav, spotlights] = await Promise.all([getNavigation(), getBrandSpotlights()]);
  return <BrandMenu brands={brandMenuItems(nav, spotlights)} />;
}

async function RailCollectionLinks() {
  await io();
  const nav = await getNavigation();
  return (
    <>
      {collectionLinks(nav)
        .slice(0, 3)
        .map((c) => (
          <IntentLink key={c.href} href={c.href} className="nav-link">
            {c.name}
          </IntentLink>
        ))}
    </>
  );
}

export function StoreHeader() {
  // The rail keeps the everyday shortcuts; everything else lives in the Shop panel.
  const railLinks = shop
    .filter((l) => ["men", "women", "unisex", "new"].includes(l.key))
    .map(({ name, href }) => ({ name, href }));
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      {config.announcementBar.enabled && (
        <Suspense fallback={null}>
          <HeaderAnnouncement />
        </Suspense>
      )}
      <span className="header-scroll-sentinel" aria-hidden />
      <header className="store-header">
        <div className="header-main store-width">
          <MobileMenu
            shop={shop}
            collectionsSlot={
              <Suspense fallback={null}>
                <MobileCollections />
              </Suspense>
            }
            brandsSlot={
              <Suspense fallback={null}>
                <MobileBrands />
              </Suspense>
            }
          />
          {/* Phones: back button + collapsing title (app-shell.tsx). Larger screens: the logo. */}
          <Suspense fallback={<span className="appbar-slot" aria-hidden />}>
            <AppBarBack />
          </Suspense>
          <Suspense fallback={<div className="appbar-title"><Logo /></div>}>
            <AppBarTitle logo={<Logo />} />
          </Suspense>
          <Logo className="store-logo header-logo" />
          <SearchForm className="header-search" />
          <a className="header-call" href={tel}>
            <span className="icon-tile sm">
              <Phone size={15} aria-hidden />
            </span>
            <span>
              <small>Order by phone</small>
              {config.contact.phone}
            </span>
          </a>
          <HeaderActions />
          <a className="icon-button appbar-call" href={tel} aria-label={`Call ${config.contact.phone} to order`}>
            <Phone size={18} aria-hidden />
          </a>
        </div>
        <DesktopNavigation
          links={railLinks}
          after={
            <Suspense fallback={null}>
              <RailCollectionLinks />
            </Suspense>
          }
          aside={
            <>
              <Link href="/track-order" className="nav-link">
                <Truck size={15} aria-hidden /> Track order
              </Link>
              <IntentLink href="/products?deal=true&sort=discount" className="nav-link" data-accent>
                <BadgePercent size={15} aria-hidden /> Deals
              </IntentLink>
            </>
          }
        >
          <details name="store-navigation" className="nav-menu">
            <summary className="nav-link">
              Shop <ChevronDown size={15} aria-hidden />
            </summary>
            <Suspense fallback={<ShopMenu collections={[]} />}>
              <ShopPanel />
            </Suspense>
          </details>
          <details name="store-navigation" className="nav-menu">
            <summary className="nav-link">
              Brands <ChevronDown size={15} aria-hidden />
            </summary>
            <Suspense fallback={<BrandMenu brands={[]} />}>
              <BrandPanel />
            </Suspense>
          </details>
        </DesktopNavigation>
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
      </header>
    </>
  );
}

async function FooterPages() {
  await io();
  const { pages } = await getNavigation();
  return (
    <>
      {pages.map((page) => (
        <Link key={page.slug} href={`/pages/${page.slug}`}>
          {page.title}
        </Link>
      ))}
    </>
  );
}

async function FooterYear() {
  await io();
  return <>{new Date().getFullYear()}</>;
}

export function StoreFooter() {
  const socialIcons = {
    facebook: MessageCircle,
    instagram: Camera,
    youtube: Video,
    tiktok: Music2,
  };
  const socials = Object.entries(config.contact.social).filter(([, url]) => url);
  return (
    <footer className="store-footer">
      <div className="store-width">
        <div className="footer-card">
          <div className="footer-brand">
            <Logo className="store-logo footer-logo" />
            <p>{config.store.tagline}</p>
            <ul className="footer-contact">
              <li>
                <Phone size={15} aria-hidden />
                <a href={tel}>{config.contact.phone}</a>
                {whatsappHref && (
                  <>
                    {" · "}
                    <a href={whatsappHref}>WhatsApp</a>
                  </>
                )}
              </li>
              {config.contact.email && (
                <li>
                  <Mail size={15} aria-hidden />
                  <a href={`mailto:${config.contact.email}`}>{config.contact.email}</a>
                </li>
              )}
              {config.contact.addressLines.length > 0 && (
                <li>
                  <MapPin size={15} aria-hidden />
                  <address>{config.contact.addressLines.join(", ")}</address>
                </li>
              )}
            </ul>
            {socials.length > 0 && (
              <div className="social-links">
                {socials.map(([key, url]) => {
                  const Icon = socialIcons[key as keyof typeof socialIcons];
                  return (
                    <a key={key} href={url!} aria-label={key} className="icon-button">
                      <Icon size={17} />
                    </a>
                  );
                })}
              </div>
            )}
          </div>
          <nav aria-label="Shop" className="footer-links">
            <p>Shop</p>
            <Link href="/products">All watches</Link>
            <Link href="/brands">Brands</Link>
            <Link href="/products?new=true">New arrivals</Link>
            <Link href="/products?deal=true&sort=discount">Deals</Link>
          </nav>
          <nav aria-label="Help and information" className="footer-links">
            <p>Help</p>
            <Link href="/track-order">Track your order</Link>
            <Suspense fallback={null}>
              <FooterPages />
            </Suspense>
          </nav>
          <div className="footer-newsletter">
            <Newsletter />
          </div>
        </div>
        <div className="footer-bottom">
          <p>
            © <Suspense fallback={null}><FooterYear /></Suspense> {config.store.name}
          </p>
          <ul className="payment-chips" aria-label="Payment methods">
            {paymentNames.map((name) => (
              <li key={name} className="chip">
                {name}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
