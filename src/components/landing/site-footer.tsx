import Link from "next/link";
import brand from "@/components/brand/brand.module.css";
import { LogoMark } from "@/components/ui/logo-mark";
import { cn } from "@/lib/utils";

export function SiteFooter({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <footer className={brand.footer}>
      <div className={cn(brand.bar, brand.wrap)}>
        <p className={brand.brand}>
          <LogoMark surface="dark" />
          Flucent
        </p>
        <nav aria-label="Footer">
          <Link href="/privacy" className={brand.textlink}>
            Privacy
          </Link>
          <Link href="/terms" className={brand.textlink}>
            Terms
          </Link>
          {!signedIn && (
            <Link href="/login" className={brand.textlink}>
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </footer>
  );
}
