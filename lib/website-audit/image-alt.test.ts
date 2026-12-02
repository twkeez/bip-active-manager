import { load } from "cheerio";
import { describe, expect, it } from "vitest";
import { altProblem, describeImageIssue, readImageIssues, whereImage } from "./image-alt";

describe("alt text", () => {
  it("tells a description from a placeholder, a file name and a single letter", () => {
    expect(altProblem(undefined, false)).toBe("missing");
    expect(altProblem("", false)).toBeNull();
    expect(altProblem("", true)).toBe("empty_link");
    expect(altProblem("Business Logo Alt Tag", false)).toBe("placeholder");
    expect(altProblem("logo", false)).toBe("placeholder");
    expect(altProblem("Image 3", false)).toBe("placeholder");
    expect(altProblem("C", false)).toBe("too_short");
    expect(altProblem("IMG_2041.jpg", false)).toBe("file_name");
    expect(altProblem("team-photo-final-2", false)).toBe("file_name");
    expect(altProblem("Example Vet logo", false)).toBeNull();
    expect(altProblem("Dr. Sample examining a tabby cat", false)).toBeNull();
    expect(altProblem("Fear Free certified", false)).toBeNull();
    expect(altProblem("\u2714", false)).toBeNull();
    expect(altProblem("\u{1F499}", false)).toBeNull();
    expect(altProblem("?", false)).toBe("too_short");
  });

  it("lists the problem pictures with where each one is", () => {
    const $ = load(`<html><body>
      <header class="site-header"><a href="/"><img class="site-logo" src="/img/logo.png" alt="C"></a></header>
      <main>
        <img src="/img/hero.jpg" alt="A vet holding a small dog">
        <h2>Meet Our Team</h2>
        <img src="/img/dr-sample.jpg">
        <img src="/img/dr-sample.jpg">
        <img src="/img/swirl.png" alt="">
        <img src="/px.gif" width="1" height="1">
        <h2>Our Services</h2>
        <img data-src="/img/dental.jpg" src="data:image/gif;base64,AAAA" alt="DSC_0042">
      </main>
      <footer class="site-footer"><a href="https://www.example.org/"><img src="/img/badge.png" alt=""></a></footer>
    </body></html>`);
    const { imageCount, imageIssues } = readImageIssues($, "https://www.example-vet.com/about");
    expect(imageCount).toBe(7);
    expect(imageIssues.map((i) => [i.problem, i.area, i.heading])).toEqual([
      ["too_short", "header", undefined],
      ["missing", "content", "Meet Our Team"],
      ["file_name", "content", "Our Services"],
      ["empty_link", "footer", undefined],
    ]);
    expect(describeImageIssue(imageIssues[0])).toBe('The logo (logo.png) has the alt text "C", which is too short to describe anything');
    expect(whereImage(imageIssues[0])).toBe("in the top bar");
    expect(whereImage(imageIssues[1])).toBe('in the page\'s own content, under the heading "Meet Our Team"');
    expect(describeImageIssue(imageIssues[3])).toContain("is a link to https://www.example.org/ with empty alt text");
  });
});
