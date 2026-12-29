"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const AppSheet = DialogPrimitive.Root;
export const AppSheetTrigger = DialogPrimitive.Trigger;

/** A panel over the page: slides up from the bottom on phones, sits in the middle on larger screens. */
export function AppSheetContent({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#16132b]/50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        {...(description ? {} : { "aria-describedby": undefined })}
        // Focus the panel itself, so opening it with a tap does not ring the close button.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[26px] bg-white px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-5 text-ink-900 outline-none duration-200",
          "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom motion-reduce:!animate-none",
          "sm:inset-0 sm:m-auto sm:h-fit sm:w-[min(480px,90vw)] sm:rounded-[26px] sm:p-7",
          "sm:data-[state=closed]:slide-out-to-bottom-0 sm:data-[state=open]:slide-in-from-bottom-0 sm:data-[state=closed]:fade-out-0 sm:data-[state=open]:fade-in-0",
          className
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <DialogPrimitive.Title className="pt-1.5 text-[26px] font-extrabold leading-[1.1]">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Close className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#eeebe5] hover:bg-[#ede8ff] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[#302184]">
            <X aria-hidden className="h-5 w-5" strokeWidth={2.4} />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        </div>
        {description && <DialogPrimitive.Description className="mt-1.5 text-[16px] leading-snug text-[#625e74]">{description}</DialogPrimitive.Description>}
        <div className="mt-4">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
