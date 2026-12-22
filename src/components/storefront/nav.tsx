"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  BadgePercent,
  ChevronDown,
  ChevronRight,
  Heart,
  Layers,
  LayoutGrid,
  Mars,
  MessageCircle,
  Phone,
  Sparkles,
  Tag,
  Truck,
  Venus,
  VenusAndMars,
  X,
  Menu,
} from "lucide-react";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { label } from "@/lib/catalog/labels";
import { storeConfig } from "../../../store.config";
import { Media } from "./media";
import { IntentLink } from "./intent-link";
import { SearchForm } from "./search-suggest";
import { SheetGrabber } from "./sheet-drag";
import { usePhone } from "./device";
import { menuStore, useMenuOpen } from "./app-shell";

/* Serializable nav data built by the server header (shell.tsx). Icons are
   looked up by key here, because components can't cross the server boundary. */
export type ShopKey = "all" | "men" | "women" | "unisex" | "new" | "deals";
export type ShopLink = { key: ShopKey; name: string; href: string; hint: string };
export type CollectionLink = { name: string; href: string; image: string | null; hint: string | null };
export type BrandMenuItem = {
  id: string;
  name: string;
  href: string;
  type: string;
  isFeatured: boolean;
  spotlight?: { name: string; href: string; imageUrl: string };
};
const shopIcons = {
  all: LayoutGrid,
  men: Mars,
  women: Venus,
  unisex: VenusAndMars,
  new: Sparkles,
  deals: BadgePercent,
} satisfies Record<ShopKey, unknown>;

const tel = `tel:${storeConfig.contact.phone.replace(/\s/g, "")}`;
const whatsapp = storeConfig.contact.whatsapp
  ? `https://wa.me/${storeConfig.contact.whatsapp.replace(/\D/g, "")}`
  : null;

/** Two-letter monogram for a brand tile. */
export function monogram(name: string) {
  const words = name.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}

/** Monogram tile. Brand logos are usually wordmarks, unreadable at 40px. */
function BrandAvatar({ name }: { name: string }) {
  return (
    <span className="icon-tile brand-avatar" aria-hidden>
      {monogram(name)}
    </span>
  );
}

function NavLinks({ links, path }: { links: { name: string; href: string }[]; path?: string }) {
  return (
    <>
      {links.map((link) => (
        <IntentLink
          key={link.href}
          href={link.href}
          className="nav-link"
          aria-current={path === link.href ? "page" : undefined}
        >
          {link.name}
        </IntentLink>
      ))}
    </>
  );
}

/** Pathname-dependent active state stays out of the static shell. */
function PathNavLinks({ links }: { links: { name: string; href: string }[] }) {
  const path = usePathname();
  return <NavLinks links={links} path={path} />;
}

function CloseMenusOnNavigate({ onNavigate }: { onNavigate: () => void }) {
  const path = usePathname();
  // Menus close when the route changes (a link inside a panel was followed).
  useEffect(() => {
    onNavigate();
  }, [path, onNavigate]);
  return null;
}

/**
 * Desktop category row: a grey rail whose white highlight glides to the item
 * under the pointer (or keyboard focus). The highlight is one layer clipped to
 * the item's box, so moving it never reflows. Closes menus on outside click / Escape.
 */
export function DesktopNavigation({
  links,
  after,
  children,
  aside,
}: {
  links: { name: string; href: string }[];
  after?: React.ReactNode;
  children: React.ReactNode;
  aside: React.ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const glow = useRef<HTMLSpanElement>(null);
  const closeAll = useCallback(
    () => ref.current?.querySelectorAll("details[open]").forEach((el) => el.removeAttribute("open")),
    [],
  );
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) closeAll();
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [closeAll]);
  const moveTo = (target: EventTarget | null) => {
    const item = (target as HTMLElement | null)?.closest<HTMLElement>(".nav-link");
    const layer = glow.current;
    if (!item || !layer || !rail.current?.contains(item) || !ref.current) return;
    // The glow covers the whole nav (its containing block), so clip relative to that.
    const r = ref.current.getBoundingClientRect();
    const i = item.getBoundingClientRect();
    const clip = `inset(${i.top - r.top}px ${r.right - i.right}px ${r.bottom - i.bottom}px ${i.left - r.left}px round ${getComputedStyle(item).borderRadius})`;
    if (layer.dataset.hidden !== undefined) {
      // Appearing: jump to the item, then fade in. Only item-to-item moves glide.
      layer.style.transition = "none";
      layer.style.clipPath = clip;
      void layer.offsetWidth;
      layer.style.transition = "";
      delete layer.dataset.hidden;
    } else layer.style.clipPath = clip;
  };
  const hide = () => glow.current?.setAttribute("data-hidden", "");
  return (
    <nav
      ref={ref}
      aria-label="Main navigation"
      className="desktop-nav store-width"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          closeAll();
          hide();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          const open = ref.current?.querySelector<HTMLDetailsElement>("details[open]");
          open?.removeAttribute("open");
          open?.querySelector("summary")?.focus();
        }
      }}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a")) closeAll();
      }}
    >
      <Suspense fallback={null}>
        <CloseMenusOnNavigate onNavigate={closeAll} />
      </Suspense>
      <div
        ref={rail}
        className="nav-rail"
        onPointerOver={(event) => event.pointerType === "mouse" && moveTo(event.target)}
        onPointerLeave={hide}
        onFocus={(event) => event.target.matches(":focus-visible") && moveTo(event.target)}
      >
        <span ref={glow} className="nav-glow" aria-hidden data-hidden="" />
        {children}
        <Suspense fallback={<NavLinks links={links} />}>
          <PathNavLinks links={links} />
        </Suspense>
        {after}
      </div>
      <div className="nav-aside">{aside}</div>
    </nav>
  );
}

/** Desktop "Brands" mega panel: hovering or focusing a brand swaps in its lead watch on the right. */
export function BrandMenu({ brands }: { brands: BrandMenuItem[] }) {
  const withSpotlight = brands.filter((b) => b.spotlight);
  const initial = (withSpotlight.find((b) => b.isFeatured) ?? withSpotlight[0])?.id;
  const [active, setActive] = useState(initial);
  return (
    <div className="nav-panel brand-panel" onMouseLeave={() => setActive(initial)}>
      <div className="nav-card">
        <div className="nav-card-head">
          <p>
            Brands <span className="count-pill">{brands.length}</span>
          </p>
          <Link href="/brands" className="nav-card-link">
            All brands A–Z <ArrowUpRight size={15} aria-hidden />
          </Link>
        </div>
        <div className="nav-brand-grid">
          {brands.map((b) => (
            <IntentLink
              key={b.id}
              href={b.href}
              className="nav-row"
              data-active={b.id === active || undefined}
              onMouseEnter={() => b.spotlight && setActive(b.id)}
              onFocus={() => b.spotlight && setActive(b.id)}
            >
              <BrandAvatar name={b.name} />
              <span className="nav-row-copy">
                <strong>{b.name}</strong>
                <small>{label(b.type)}</small>
              </span>
            </IntentLink>
          ))}
        </div>
      </div>
      {withSpotlight.length > 0 && (
        <div className="nav-feature">
          {withSpotlight.map((b) => (
            <IntentLink
              key={b.id}
              href={b.spotlight!.href}
              className="nav-feature-card"
              data-active={b.id === active || undefined}
              inert={b.id !== active}
            >
              <Media src={b.spotlight!.imageUrl} alt="" sizes="420px" />
              <span className="nav-feature-caption">
                <span>
                  <small>{b.name} spotlight</small>
                  <strong>{b.spotlight!.name}</strong>
                </span>
                <span className="arrow-chip" aria-hidden>
                  <ArrowUpRight size={16} />
                </span>
              </span>
            </IntentLink>
          ))}
        </div>
      )}
    </div>
  );
}

function ShopIcon({ k }: { k: ShopKey }) {
  const Icon = shopIcons[k];
  return (
    <span className="icon-tile" data-tone={k === "deals" ? "deal" : undefined} aria-hidden>
      <Icon size={17} />
    </span>
  );
}

function ShopLinks({ shop, path }: { shop: ShopLink[]; path?: string }) {
  return (
    <>
      {shop.map((link) => (
        <IntentLink key={link.href} href={link.href} className="menu-link" aria-current={link.href === path ? "page" : undefined}>
          <ShopIcon k={link.key} />
          <span className="menu-link-copy">
            {link.name}
            <small>{link.hint}</small>
          </span>
          <ChevronRight size={16} className="menu-link-go" aria-hidden />
        </IntentLink>
      ))}
    </>
  );
}

function PathShopLinks({ shop }: { shop: ShopLink[] }) {
  const path = usePathname();
  return <ShopLinks shop={shop} path={path} />;
}

function HelpLinks({ path }: { path?: string }) {
  return (
    <>
      <Link href="/track-order" className="menu-link" aria-current={path === "/track-order" ? "page" : undefined}>
        <span className="icon-tile" aria-hidden>
          <Truck size={17} />
        </span>
        <span className="menu-link-copy">Track your order</span>
        <ChevronRight size={16} className="menu-link-go" aria-hidden />
      </Link>
      {storeConfig.features.wishlist && (
        <Link href="/wishlist" className="menu-link" aria-current={path === "/wishlist" ? "page" : undefined}>
          <span className="icon-tile" aria-hidden>
            <Heart size={17} />
          </span>
          <span className="menu-link-copy">Wishlist</span>
          <ChevronRight size={16} className="menu-link-go" aria-hidden />
        </Link>
      )}
    </>
  );
}

function PathHelpLinks() {
  const path = usePathname();
  return <HelpLinks path={path} />;
}

/** Collections group in the mobile sheet, streamed once navigation loads. */
export function MobileCollectionLinks({ collections }: { collections: CollectionLink[] }) {
  const path = usePathname();
  if (!collections.length) return null;
  return (
    <>
      <p className="menu-label">Collections</p>
      {collections.map((c) => (
        <IntentLink key={c.href} href={c.href} className="menu-link" aria-current={c.href === path ? "page" : undefined}>
          <span className="icon-tile" aria-hidden>
            {c.image ? <Media src={c.image} alt="" sizes="48px" /> : <Layers size={17} />}
          </span>
          <span className="menu-link-copy">{c.name}</span>
          <ChevronRight size={16} className="menu-link-go" aria-hidden />
        </IntentLink>
      ))}
    </>
  );
}

/** Brands group in the mobile sheet, streamed once navigation loads. */
export function MobileBrandLinks({
  brands,
}: {
  brands: Pick<BrandMenuItem, "id" | "name" | "href">[];
}) {
  return (
    <details className="menu-brands">
      <summary className="menu-link">
        <span className="icon-tile" aria-hidden>
          <Tag size={17} />
        </span>
        <span className="menu-link-copy">
          Brands
          <small>{brands.length} houses</small>
        </span>
        <ChevronDown size={16} className="menu-link-go" aria-hidden />
      </summary>
      <div className="menu-brand-grid">
        {brands.map((b) => (
          <IntentLink key={b.id} href={b.href} className="menu-brand">
            <BrandAvatar name={b.name} />
            <span>{b.name}</span>
          </IntentLink>
        ))}
        <Link href="/brands" className="menu-brand menu-brand-all">
          All brands A–Z <ArrowUpRight size={15} aria-hidden />
        </Link>
      </div>
    </details>
  );
}

/** Phone/tablet drawer, laid out like the admin sidebar: labelled groups of icon-tile rows. */
export function MobileMenu({
  shop,
  collectionsSlot,
  brandsSlot,
}: {
  shop: ShopLink[];
  collectionsSlot?: React.ReactNode;
  brandsSlot?: React.ReactNode;
}) {
  const open = useMenuOpen();
  const setOpen = menuStore.set;
  const phone = usePhone();
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger className="icon-button mobile-only" aria-label="Open menu">
        <Menu size={19} />
      </SheetTrigger>
      <SheetContent side={phone ? "bottom" : "left"} className="store-sheet menu-sheet" showCloseButton={false}>
        <SheetGrabber onDismiss={() => setOpen(false)} />
        <div className="menu-sheet-head">
          <SheetTitle className="store-logo">{phone ? "Shop" : storeConfig.store.name}</SheetTitle>
          <SheetClose className="icon-button" aria-label="Close menu">
            <X size={18} />
          </SheetClose>
        </div>
        <SheetDescription className="sr-only">Shop watches by collection or brand</SheetDescription>
        <nav
          aria-label="Mobile navigation"
          className="menu-sheet-nav"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) setOpen(false);
          }}
        >
          <SearchForm className="menu-search" />
          <p className="menu-label">Shop</p>
          <Suspense fallback={<ShopLinks shop={shop} />}>
            <PathShopLinks shop={shop} />
          </Suspense>
          {collectionsSlot}
          {brandsSlot}
          <p className="menu-label">Help</p>
          <Suspense fallback={<HelpLinks />}>
            <PathHelpLinks />
          </Suspense>
        </nav>
        <div className="menu-sheet-contact">
          <p>
            <small>Order by phone</small>
            {storeConfig.contact.phone}
          </p>
          <div>
            <a className="button primary" href={tel}>
              <Phone size={15} aria-hidden /> Call
            </a>
            {whatsapp && (
              <a className="button" href={whatsapp} target="_blank" rel="noreferrer">
                <MessageCircle size={15} aria-hidden /> WhatsApp
              </a>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
