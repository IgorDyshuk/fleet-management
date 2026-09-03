import {
  Fragment,
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import gsap from "gsap";
import { ScrollToPlugin } from "gsap/ScrollToPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";

import { siteContent } from "./content/siteContent";

gsap.registerPlugin(ScrollTrigger, ScrollToPlugin);

const mobileFleetQuery = "(max-width: 761px)";
const visibleMobileVehicles = 3;

type FleetVehicle = (typeof siteContent.fleet.items)[number];

function FleetVehicleCard({
  index,
  vehicle,
}: {
  index: number;
  vehicle: FleetVehicle;
}) {
  return (
    <article className="fleet-card">
      <div
        className="fleet-placeholder"
        data-tone={vehicle.tone}
        role="img"
        aria-label={`Місце для фотографії: ${vehicle.title}`}
      >
        <span className="placeholder-index">0{index + 1}</span>
        <div className="vehicle-shape" aria-hidden="true">
          <span className="vehicle-cabin" />
          <span className="vehicle-body" />
          <span className="vehicle-wheel vehicle-wheel-one" />
          <span className="vehicle-wheel vehicle-wheel-two" />
        </div>
        <span className="placeholder-label">Місце для фото</span>
      </div>
      <div className="fleet-card-content">
        <p>{vehicle.category}</p>
        <h3>{vehicle.title}</h3>
        <span>{vehicle.description}</span>
        <small>{vehicle.capacity}</small>
      </div>
    </article>
  );
}

export function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [fleetExpanded, setFleetExpanded] = useState(false);
  const [mobileFleet, setMobileFleet] = useState(() =>
    window.matchMedia(mobileFleetQuery).matches,
  );
  const appRef = useRef<HTMLDivElement>(null);
  const fleetExtraRef = useRef<HTMLDivElement>(null);
  const fleetExpandedRef = useRef(false);
  const fleetToggleTweenRef = useRef<gsap.core.Tween | null>(null);
  const aboutTitleParts = siteContent.about.title.split(".");

  useEffect(() => {
    if (!menuOpen) return undefined;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);

  const handleAnchorClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    href: string,
  ) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey)
      return;

    const target = document.querySelector<HTMLElement>(href);
    if (!target) return;

    event.preventDefault();
    setMenuOpen(false);

    const offsetY =
      Number.parseFloat(window.getComputedStyle(target).scrollMarginTop) || 0;
    window.history.pushState(null, "", href);
    gsap.killTweensOf(window);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      window.scrollTo(
        0,
        window.scrollY + target.getBoundingClientRect().top - offsetY,
      );
      return;
    }

    gsap.to(window, {
      duration: 0.65,
      ease: "power2.inOut",
      scrollTo: { offsetY, y: target },
    });
  };

  const handleFleetToggle = () => {
    const extra = fleetExtraRef.current;
    if (!extra || !window.matchMedia(mobileFleetQuery).matches) return;

    fleetToggleTweenRef.current?.kill();

    const nextExpanded = !fleetExpandedRef.current;
    const currentHeight = extra.offsetHeight;
    const targetHeight = nextExpanded ? extra.scrollHeight : 0;

    fleetExpandedRef.current = nextExpanded;
    setFleetExpanded(nextExpanded);

    gsap.set(extra, { height: currentHeight, overflow: "hidden" });

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.set(extra, {
        height: nextExpanded ? "auto" : 0,
        overflow: nextExpanded ? "visible" : "hidden",
      });
      return;
    }

    fleetToggleTweenRef.current = gsap.to(extra, {
      duration: 0.68,
      ease: "power2.inOut",
      height: targetHeight,
      onComplete: () => {
        if (fleetExpandedRef.current === nextExpanded) {
          gsap.set(extra, {
            height: nextExpanded ? "auto" : 0,
            overflow: nextExpanded ? "visible" : "hidden",
          });
        }
        fleetToggleTweenRef.current = null;
      },
    });
  };

  useLayoutEffect(() => {
    const extra = fleetExtraRef.current;
    if (!extra) return undefined;

    const mediaQuery = window.matchMedia(mobileFleetQuery);
    const syncFleetMode = () => {
      fleetToggleTweenRef.current?.kill();
      fleetToggleTweenRef.current = null;
      setMobileFleet(mediaQuery.matches);

      if (mediaQuery.matches) {
        gsap.set(extra, {
          height: fleetExpandedRef.current ? "auto" : 0,
          overflow: fleetExpandedRef.current ? "visible" : "hidden",
        });
      } else {
        gsap.set(extra, { clearProps: "height,overflow" });
      }
    };

    syncFleetMode();
    mediaQuery.addEventListener("change", syncFleetMode);

    return () => {
      mediaQuery.removeEventListener("change", syncFleetMode);
      fleetToggleTweenRef.current?.kill();
      fleetToggleTweenRef.current = null;
      gsap.set(extra, { clearProps: "height,overflow" });
    };
  }, []);

  useLayoutEffect(() => {
    const media = gsap.matchMedia();
    const context = gsap.context(() => {
      media.add("(prefers-reduced-motion: no-preference)", () => {
        gsap
          .timeline({ defaults: { ease: "power3.out" } })
          .from(".site-header", { autoAlpha: 0, duration: 0.6, y: -18 })
          .from(
            ".hero .eyebrow",
            { autoAlpha: 0, duration: 0.5, y: 18 },
            "-=0.15",
          )
          .from(".hero h1", { autoAlpha: 0, duration: 1, y: 56 }, "-=0.3")
          .from(
            ".hero-description",
            { autoAlpha: 0, duration: 0.7, y: 24 },
            "-=0.55",
          )
          .from(
            ".hero .primary-action",
            { autoAlpha: 0, duration: 0.55, y: 18 },
            "-=0.4",
          )
          .from(
            ".hero-aside, .scroll-cue",
            { autoAlpha: 0, duration: 0.6 },
            "-=0.2",
          );

        gsap.to(".hero-orbit-one", {
          rotate: 18,
          scrollTrigger: {
            scrub: 1.4,
            start: "top top",
            end: "bottom top",
            trigger: ".hero",
          },
        });

        gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((element) => {
          gsap.from(element, {
            autoAlpha: 0,
            duration: 0.8,
            ease: "power3.out",
            scrollTrigger: {
              start: "top 86%",
              toggleActions: "play none none none",
              trigger: element,
            },
            y: 36,
          });
        });

        gsap.utils.toArray<HTMLElement>("[data-stagger]").forEach((group) => {
          const targets = group.matches(".fleet-grid")
            ? group.querySelectorAll<HTMLElement>(".fleet-card")
            : group.children;

          gsap.from(targets, {
            autoAlpha: 0,
            duration: 0.65,
            ease: "power3.out",
            stagger: 0.1,
            scrollTrigger: {
              start: "top 84%",
              toggleActions: "play none none none",
              trigger: group,
            },
            y: 28,
          });
        });
      });

      media.add(
        "(min-width: 1281px) and (prefers-reduced-motion: no-preference)",
        () => {
          const scrollSpace =
            document.querySelector<HTMLElement>(".fleet-scroll-space");
          const stage = document.querySelector<HTMLElement>(".fleet-stage");
          const track = document.querySelector<HTMLElement>(".fleet-grid");
          if (!scrollSpace || !stage || !track) return undefined;

          const horizontalDistance = () =>
            Math.max(0, track.scrollWidth - stage.clientWidth);
          const stickyTop = () =>
            Number.parseFloat(window.getComputedStyle(stage).top) || 150;
          const updateScrollSpaceHeight = () => {
            scrollSpace.style.height = `${stage.offsetHeight + horizontalDistance()}px`;
          };

          updateScrollSpaceHeight();
          ScrollTrigger.addEventListener(
            "refreshInit",
            updateScrollSpaceHeight,
          );

          const horizontalTween = gsap.to(track, {
            x: () => -horizontalDistance(),
            ease: "none",
            scrollTrigger: {
              end: () => `+=${horizontalDistance()}`,
              invalidateOnRefresh: true,
              scrub: 0.8,
              start: () => `top ${stickyTop()}px`,
              trigger: scrollSpace,
            },
          });

          const verticalBlendDistance = 72;
          const setStageOffset = gsap.quickSetter(stage, "y", "px");
          const updateVerticalBlend = (self: ScrollTrigger) => {
            const horizontalTrigger = horizontalTween.scrollTrigger;
            if (!horizontalTrigger) return;

            const scrollPosition = self.scroll();
            const stickyStart = horizontalTrigger.start;
            const stickyEnd = horizontalTrigger.end;
            let offset = 0;

            if (
              scrollPosition >= stickyStart - verticalBlendDistance &&
              scrollPosition <= stickyStart + verticalBlendDistance
            ) {
              const distanceFromStart = scrollPosition - stickyStart;
              const progress =
                (distanceFromStart + verticalBlendDistance) /
                (verticalBlendDistance * 2);
              const softenedPosition =
                verticalBlendDistance * (1 - progress) ** 2;
              const stickyPosition =
                distanceFromStart < 0 ? -distanceFromStart : 0;

              offset = softenedPosition - stickyPosition;
            } else if (
              scrollPosition >= stickyEnd - verticalBlendDistance &&
              scrollPosition <= stickyEnd + verticalBlendDistance
            ) {
              const distanceFromEnd = scrollPosition - stickyEnd;
              const progress =
                (distanceFromEnd + verticalBlendDistance) /
                (verticalBlendDistance * 2);
              const softenedPosition =
                -verticalBlendDistance * progress ** 2;
              const stickyPosition =
                distanceFromEnd > 0 ? -distanceFromEnd : 0;

              offset = softenedPosition - stickyPosition;
            }

            setStageOffset(offset);
          };

          const verticalBlendTrigger = ScrollTrigger.create({
            end: () =>
              `+=${horizontalDistance() + verticalBlendDistance * 2}`,
            invalidateOnRefresh: true,
            onRefresh: updateVerticalBlend,
            onUpdate: updateVerticalBlend,
            start: () =>
              `top ${stickyTop() + verticalBlendDistance}px`,
            trigger: scrollSpace,
          });

          return () => {
            ScrollTrigger.removeEventListener(
              "refreshInit",
              updateScrollSpaceHeight,
            );
            verticalBlendTrigger.kill();
            horizontalTween.scrollTrigger?.kill();
            horizontalTween.kill();
            scrollSpace.style.removeProperty("height");
            gsap.set(stage, { clearProps: "transform" });
            gsap.set(track, { clearProps: "transform" });
          };
        },
      );
    }, appRef);

    return () => {
      context.revert();
      media.revert();
    };
  }, []);

  return (
    <div className="site-shell" ref={appRef}>
      <header className="site-header">
        <a
          className="brand"
          href="#top"
          aria-label="На головну"
          onClick={(event) => handleAnchorClick(event, "#top")}
        >
          <span className="brand-mark" aria-hidden="true">
            N
          </span>
          <span>
            <small>{siteContent.brand.eyebrow}</small>
            <strong>{siteContent.brand.name}</strong>
          </span>
        </a>

        <button
          className="menu-button"
          type="button"
          aria-controls="primary-navigation"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Закрити меню" : "Відкрити меню"}
          onClick={() => setMenuOpen((current) => !current)}
        >
          <span />
          <span />
        </button>

        <nav
          id="primary-navigation"
          className={menuOpen ? "navigation navigation-open" : "navigation"}
          aria-label="Основна навігація"
        >
          {siteContent.navigation.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(event) => handleAnchorClick(event, item.href)}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>

      <main id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-orbit hero-orbit-one" aria-hidden="true" />
          <div className="hero-orbit hero-orbit-two" aria-hidden="true" />
          <div className="hero-content">
            <p className="eyebrow">{siteContent.hero.kicker}</p>
            <h1 id="hero-title">{siteContent.hero.title}</h1>
            <p className="hero-description">{siteContent.hero.description}</p>
            <a className="primary-action" href={siteContent.contacts.phoneHref}>
              {siteContent.hero.phoneLabel}
              <span aria-hidden="true">↗</span>
            </a>
          </div>
          <div className="hero-aside" aria-hidden="true">
            <span className="hero-line" />
            <p>
              Делікатність
              <br />
              Відповідальність
              <br />
              Повага
            </p>
          </div>
          <a
            className="scroll-cue"
            href="#about"
            onClick={(event) => handleAnchorClick(event, "#about")}
          >
            <span aria-hidden="true">↓</span>
            Дізнатися більше
          </a>
        </section>

        <section
          className="section about-section"
          id="about"
          aria-labelledby="about-title"
        >
          <div className="section-heading about-heading" data-reveal>
            <p className="eyebrow">{siteContent.about.eyebrow}</p>
            <h2 id="about-title">
              {aboutTitleParts.map((part, index) => (
                <Fragment key={`${part}-${index}`}>
                  {part}
                  {index < aboutTitleParts.length - 1 && (
                    <span className="heading-period">.</span>
                  )}
                </Fragment>
              ))}
            </h2>
          </div>
          <div className="about-copy" data-reveal>
            {siteContent.about.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
          <div className="value-grid" data-stagger>
            {siteContent.about.values.map((value) => (
              <article className="value-card" key={value.label}>
                <strong>{value.number}</strong>
                <span>{value.label}</span>
              </article>
            ))}
          </div>
        </section>

        <section
          className="section services-section"
          id="services"
          aria-labelledby="services-title"
        >
          <div className="section-intro" data-reveal>
            <div>
              <p className="eyebrow">{siteContent.services.eyebrow}</p>
              <h2 id="services-title">{siteContent.services.title}</h2>
            </div>
            <p>{siteContent.services.description}</p>
          </div>
          <div className="services-grid" data-stagger>
            {siteContent.services.items.map((service) => (
              <a
                className="service-card"
                href="#contacts"
                key={service.number}
                aria-label={`${service.title}: перейти до контактів`}
                onClick={(event) => handleAnchorClick(event, "#contacts")}
              >
                <span className="card-number">{service.number}</span>
                <div>
                  <h3>{service.title}</h3>
                  <p>{service.description}</p>
                </div>
                <span className="card-arrow" aria-hidden="true">
                  ↗
                </span>
              </a>
            ))}
          </div>
        </section>

        <section
          className="section fleet-section"
          id="fleet"
          aria-labelledby="fleet-title"
        >
          <div className="section-intro" data-reveal>
            <div>
              <p className="eyebrow">{siteContent.fleet.eyebrow}</p>
              <h2 id="fleet-title">{siteContent.fleet.title}</h2>
            </div>
            <p>{siteContent.fleet.description}</p>
          </div>
          <div className="fleet-scroll-space">
            <div className="fleet-stage">
              <div className="fleet-grid" data-stagger>
                {siteContent.fleet.items
                  .slice(0, visibleMobileVehicles)
                  .map((vehicle, index) => (
                    <FleetVehicleCard
                      index={index}
                      key={vehicle.title}
                      vehicle={vehicle}
                    />
                  ))}
                <div
                  className={`fleet-extra${fleetExpanded ? " fleet-extra-expanded" : ""}`}
                  id="fleet-extra"
                  ref={fleetExtraRef}
                  aria-hidden={mobileFleet && !fleetExpanded ? true : undefined}
                >
                  <div className="fleet-extra-grid">
                    {siteContent.fleet.items
                      .slice(visibleMobileVehicles)
                      .map((vehicle, extraIndex) => (
                        <FleetVehicleCard
                          index={extraIndex + visibleMobileVehicles}
                          key={vehicle.title}
                          vehicle={vehicle}
                        />
                      ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <button
            className="fleet-toggle"
            type="button"
            aria-controls="fleet-extra"
            aria-expanded={fleetExpanded}
            onClick={handleFleetToggle}
          >
            <span>{fleetExpanded ? "Сховати" : "Показати більше"}</span>
            <span className="fleet-toggle-icon" aria-hidden="true">
              ↓
            </span>
          </button>
        </section>

        <section
          className="contact-section"
          id="contacts"
          aria-labelledby="contacts-title"
        >
          <div className="contact-panel" data-reveal>
            <div className="contact-copy">
              <p className="eyebrow">{siteContent.contacts.eyebrow}</p>
              <h2 id="contacts-title">{siteContent.contacts.title}</h2>
              <p>{siteContent.contacts.description}</p>
              <a
                className="primary-action contact-action"
                href={siteContent.contacts.phoneHref}
              >
                {siteContent.contacts.phone}
                <span aria-hidden="true">↗</span>
              </a>
            </div>
            <address className="contact-details">
              <a href={siteContent.contacts.phoneHref}>
                <small>Телефон</small>
                <strong>{siteContent.contacts.phone}</strong>
              </a>
              <a href={siteContent.contacts.emailHref}>
                <small>Email</small>
                <strong>{siteContent.contacts.email}</strong>
              </a>
              <div>
                <small>Регіон роботи</small>
                <strong>{siteContent.contacts.region}</strong>
              </div>
              <div>
                <small>Графік</small>
                <strong>{siteContent.contacts.schedule}</strong>
              </div>
            </address>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <a
          className="brand footer-brand"
          href="#top"
          aria-label="На початок сторінки"
          onClick={(event) => handleAnchorClick(event, "#top")}
        >
          <span className="brand-mark" aria-hidden="true">
            N
          </span>
          <span>
            <small>{siteContent.brand.eyebrow}</small>
            <strong>{siteContent.brand.name}</strong>
          </span>
        </a>
        <p>
          © {new Date().getFullYear()} {siteContent.brand.name}. Усі права
          захищені.
        </p>
        <p className="demo-note">Демонстраційний макет · дані буде замінено</p>
      </footer>
    </div>
  );
}
