"use client";
import Link from "next/link";
import { useState, type ComponentProps } from "react";

type IntentLinkProps = Omit<ComponentProps<typeof Link>, "prefetch">;

/**
 * Link for dense lists and grids: the default "auto" prefetch still delivers
 * the shared App Shell as the link enters the viewport, while hover or keyboard
 * focus upgrades that link to prefetch={true} so cached content that depends on
 * its URL data resolves before the click. Touch taps skip the upgrade because
 * the prefetch would not finish before navigation; they use the App Shell.
 */
export function IntentLink({
  onPointerEnter,
  onFocus,
  ...props
}: IntentLinkProps) {
  const [intent, setIntent] = useState(false);
  const mark = () => {
    if (!intent) setIntent(true);
  };
  return (
    <Link
      {...props}
      prefetch={intent ? true : "auto"}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") mark();
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) mark();
        onFocus?.(event);
      }}
    />
  );
}
