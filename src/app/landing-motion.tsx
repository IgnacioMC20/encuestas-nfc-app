"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function LandingMotion({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");

    if (!root || preference.matches || typeof Element.prototype.animate !== "function") return;

    const running = new Map<HTMLElement, Animation>();
    const appear = (element: HTMLElement, order = 0, duration = 600) => {
      if (preference.matches || element.matches(":focus-within, :active")) return;

      const animation = element.animate(
        [
          { opacity: 0.4, transform: "translateY(14px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration, delay: order * 90, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" },
      );

      running.set(element, animation);
      animation.onfinish = animation.oncancel = () => running.delete(element);
    };

    root.querySelectorAll<HTMLElement>("[data-landing-enter]").forEach((element, index) => {
      appear(element, index, 750);
    });

    const observer: IntersectionObserver | null = typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) return;

            const target = entry.target;
            observer?.unobserve(target);
            if (target.matches(":focus-within, :active")) return;

            if (target.dataset.landingReveal === "group") {
              Array.from(target.children).forEach((child, index) => {
                if (child instanceof HTMLElement) appear(child, index);
              });
            } else {
              appear(target, Number(target.dataset.landingOrder ?? 0));
            }
          });
        }, { threshold: 0.1, rootMargin: "0px 0px -24px 0px" })
      : null;

    root.querySelectorAll<HTMLElement>("[data-landing-reveal]").forEach((element) => observer?.observe(element));

    const interrupt = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;

      running.forEach((animation, element) => {
        if (element.contains(target) || target.contains(element)) animation.cancel();
      });
    };
    const stop = () => {
      observer?.disconnect();
      running.forEach((animation) => animation.cancel());
    };

    const stopOnReducedMotion = (event: MediaQueryListEvent) => {
      if (event.matches) stop();
    };

    preference.addEventListener("change", stopOnReducedMotion);
    root.addEventListener("focusin", interrupt);
    root.addEventListener("pointerdown", interrupt);

    return () => {
      stop();
      preference.removeEventListener("change", stopOnReducedMotion);
      root.removeEventListener("focusin", interrupt);
      root.removeEventListener("pointerdown", interrupt);
    };
  }, []);

  return <div className="landing-page" ref={rootRef}>{children}</div>;
}
