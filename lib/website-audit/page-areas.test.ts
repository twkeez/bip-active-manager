import { load } from "cheerio";
import { describe, expect, it } from "vitest";
import { describePlaces, placesOf, readPageAreas } from "./page-areas";

// A made-up builder page: the whole page sits in a wrapper whose state class
// mentions the hamburger, the phone menu is a drawer inside the top container.
const builderPage = `<html><body class="fix-mobile-scrolling">
<div id="outer" class="runtime-container hasStickyHeader hamburger-reverse">
  <div id="dmFlexHeaderContainer">
    <div id="hamburger-drawer" class="hamburger-drawer layout-drawer"><a href="/book">Request an Appoinment</a><a href="/team">Our Team</a></div>
    <div id="flex-header"><a href="/">Example Vet</a><a href="/team">Our Team</a></div>
  </div>
  <div id="dm_content">
    <h1>Meet Our Team</h1><p>Dr. Sample has cared for pets since 2009.</p>
    <h2>Meet Our Family</h2><p>Our nurses are wonderfull with nervous cats.</p>
    <a href="/book">Request an Appoinment</a>
  </div>
  <div class="dmFooterContainer"><div id="flex-footer"><p>12 Sample Road</p><a href="/book">Request an Appointment</a></div></div>
</div></body></html>`;

const themePage = `<html><body>
<header class="site-header"><nav><a href="/">Home</a><a href="/services">Services</a></nav></header>
<div class="track"><footer class="testimonials"><p>They were so kind to Biscuit.</p></footer></div>
<main><h2>Our Services</h2><p>Dental care and vaccines.</p><article><footer>Posted in News</footer></article></main>
<footer class="site-footer"><p>Call us on 555 0100</p></footer>
</body></html>`;

const read = (html: string) => {
  const $ = load(html);
  const { areas, headings } = readPageAreas($);
  return { text: $("body").text().replace(/\s+/g, " ").trim(), areas, headings };
};

describe("page areas", () => {
  it("tells the phone menu, the top bar and the footer apart on a builder page", () => {
    const page = read(builderPage);
    expect(page.areas.mobileMenu).toBe("Request an Appoinment Our Team");
    expect(page.areas.header).toBe("Example Vet Our Team");
    expect(page.areas.footer).toContain("12 Sample Road");
    // The wrapper's "hamburger-reverse" state doesn't make the whole page the phone menu.
    expect(page.headings).toEqual(["Meet Our Team", "Meet Our Family"]);
  });

  it("says every part a phrase is in, and the heading above it in the content", () => {
    const page = read(builderPage);
    expect(placesOf(page, "Request an Appoinment")).toEqual([{ area: "mobile_menu" }, { area: "content", heading: "Meet Our Family" }]);
    expect(placesOf(page, "wonderfull")).toEqual([{ area: "content", heading: "Meet Our Family" }]);
    expect(placesOf(page, "since 2009")).toEqual([{ area: "content", heading: "Meet Our Team" }]);
    expect(placesOf(page, "12 Sample Road")).toEqual([{ area: "footer" }]);
    expect(describePlaces(placesOf(page, "wonderfull"))).toBe('the page\'s own content, under the heading "Meet Our Family"');
    expect(describePlaces(placesOf(page, "12 Sample Road"))).toBe("the footer at the bottom of the page");
  });

  it("keeps a testimonial's or an article's own footer out of the site footer", () => {
    const page = read(themePage);
    expect(page.areas.footer).toBe("Call us on 555 0100");
    expect(page.areas.header).toBe("Home Services");
    expect(placesOf(page, "kind to Biscuit")).toEqual([{ area: "content", heading: undefined }]);
    expect(placesOf(page, "Posted in News")).toEqual([{ area: "content", heading: "Our Services" }]);
  });

  it("says nothing for a crawl from before the parts were recorded, or a phrase the page doesn't show", () => {
    expect(placesOf({ text: "Request an Appoinment" }, "Appoinment")).toEqual([]);
    expect(placesOf(read(themePage), "no such words")).toEqual([]);
  });
});
