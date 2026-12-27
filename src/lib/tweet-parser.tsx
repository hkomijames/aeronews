
 // src/lib/tweet-parser.tsx
import parse, { HTMLReactParserOptions, Element } from 'html-react-parser';
import { EmbeddedTweet } from 'react-tweet';
import { getTweet } from 'react-tweet/api';
import type { Tweet } from 'react-tweet/api';
import { unstable_cache } from 'next/cache';
import 'react-tweet/theme.css';
import {
  decodeEscapedButtonTags,
  sanitizeLinkAttributesInHtml,
} from '@/lib/link-attributes';
import AdSenseAd from '@/app/(public)/components/AdSenseAd';

export const getCachedTweet = unstable_cache(
  async (id: string) => {
    try {
      return (await getTweet(id)) || null;
    } catch (error) {
      console.error(`Error caching tweet ${id}:`, error);
      return null;
    }
  },
  ['static-article-tweets-v1'],
  { revalidate: 86400 }
);

function extractTweetId(url: string): string | null {
  const match = url.match(/(?:twitter|x)\.com\/\w+\/status\/(\d+)/i);
  return match ? match[1] : null;
}

interface RenderEngineProps {
  html: string;
}

function countWords(html: string): number {
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, ' ')
    .replace(/&quot;|&#39;|&apos;/gi, ' ');

  return (
    text.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || []
  ).length;
}

function insertMiddleAd(html: string, tweetDataMap: Record<string, Tweet>): string {
  const paragraphRegex = /<p\b[^>]*>[\s\S]*?<\/p>/gi;
  const paragraphs = Array.from(html.matchAll(paragraphRegex));

  const regularParagraphs = paragraphs
    .map((match) => {
      const paragraphHtml = match[0];

      const isEmbeddedTweet = /href=["']https?:\/\/(?:www\.)?(?:twitter|x)\.com\/\w+\/status\/(\d+)/i.test(
        paragraphHtml
      );

      return {
        html: paragraphHtml,
        isEmbeddedTweet,
        words: isEmbeddedTweet ? 0 : countWords(paragraphHtml),
      };
    })
    .filter((paragraph) => !paragraph.isEmbeddedTweet);

  const totalWords = regularParagraphs.reduce(
    (total, paragraph) => total + paragraph.words,
    0
  );

  if (totalWords === 0) return html;

  const halfwayPoint = totalWords / 2;
  let wordsBefore = 0;
  let targetParagraphIndex = 0;
  let smallestDistance = Infinity;

  regularParagraphs.forEach((paragraph, index) => {
    const paragraphMidpoint = wordsBefore + paragraph.words / 2;
    const distance = Math.abs(paragraphMidpoint - halfwayPoint);

    if (distance < smallestDistance) {
      smallestDistance = distance;
      targetParagraphIndex = index;
    }

    wordsBefore += paragraph.words;
  });

  let regularParagraphCount = 0;

  return html.replace(paragraphRegex, (paragraphHtml) => {
    const isEmbeddedTweet = /href=["']https?:\/\/(?:www\.)?(?:twitter|x)\.com\/\w+\/status\/(\d+)/i.test(
      paragraphHtml
    );

    if (isEmbeddedTweet) return paragraphHtml;

    const currentIndex = regularParagraphCount;
    regularParagraphCount++;

    if (currentIndex === targetParagraphIndex) {
      return `${paragraphHtml}<div data-adsense-middle-marker="true"></div>`;
    }

    return paragraphHtml;
  });
}

export async function RenderArticleContent({ html }: RenderEngineProps) {
  const hrefMatches =
    html.match(
      /href="https?:\/\/(?:www\.)?(?:twitter|x)\.com\/\w+\/status\/(\d+)/gi
    ) || [];

  const tweetIds = Array.from(
    new Set(
      hrefMatches
        .map((link) => {
          const rawId = link.match(/\/status\/(\d+)/);
          return rawId ? rawId[1] : '';
        })
        .filter(Boolean)
    )
  );

  const tweetDataMap: Record<string, Tweet> = {};

  await Promise.all(
    tweetIds.map(async (id) => {
      const data = await getCachedTweet(id);
      if (data) tweetDataMap[id] = data;
    })
  );

  const sanitizedHtml = sanitizeLinkAttributesInHtml(
    decodeEscapedButtonTags(html),
    { nofollow: false }
  );

  const htmlWithMiddleAd = insertMiddleAd(sanitizedHtml, tweetDataMap);

  const options: HTMLReactParserOptions = {
    replace: (domNode) => {
      if (domNode instanceof Element && domNode.name === 'div') {
        if (domNode.attribs['data-adsense-middle-marker'] !== undefined) {
          return (
            <div className="my-8 min-h-25 not-prose">
              <AdSenseAd slot="7176253489" />
            </div>
          );
        }
      }

      if (domNode instanceof Element && domNode.name === 'p') {
        const anchorChild = domNode.children.find(
          (child) => child instanceof Element && child.name === 'a'
        ) as Element | undefined;

        if (anchorChild) {
          const href = anchorChild.attribs.href || '';
          const id = extractTweetId(href);

          if (id && tweetDataMap[id]) {
            return (
              <div className="my-8 not-prose flex justify-center w-full react-tweet-theme">
                <EmbeddedTweet tweet={tweetDataMap[id]} />
                <script
                  dangerouslySetInnerHTML={{
                    __html: `
                      window.addEventListener('unhandledrejection', function(event) {
                        if (event.reason && event.reason.name === 'AbortError') {
                          event.preventDefault();
                        }
                      });
                    `,
                  }}
                />
              </div>
            );
          }
        }
      }

      if (domNode instanceof Element && domNode.name === 'img') {
        if (!domNode.attribs.width || !domNode.attribs.height) {
          domNode.attribs.width = '800';
          domNode.attribs.height = '450';
        }

        const normalizedClasses = (domNode.attribs.class || '')
          .split(/\s+/)
          .filter(
            (cls) =>
              cls &&
              ![
                'h-100',
                'object-cover',
                'max-h-100',
                'max-h-[400px]',
              ].includes(cls)
          )
          .join(' ');

        domNode.attribs.class = `${normalizedClasses} !h-auto`.trim();
      }

      if (domNode instanceof Element && domNode.name === 'iframe') {
        const src = domNode.attribs.src || '';

        if (
          src.includes('youtube.com') ||
          src.includes('youtube-nocookie.com')
        ) {
          domNode.attribs.referrerpolicy =
            'strict-origin-when-cross-origin';
        }
      }

      if (domNode instanceof Element && domNode.name === 'table') {
        domNode.attribs.class =
          `${domNode.attribs.class || ''} not-prose my-6 w-full border-collapse`.trim();

        domNode.attribs.style =
          `${domNode.attribs.style || ''}; border: 1px solid #ffffff; background-color: #0f172a; color: #ffffff;`.trim();

        if (
          !domNode.attribs['aria-label'] &&
          !domNode.attribs['aria-labelledby']
        ) {
          domNode.attribs['aria-label'] = 'Data table';
        }
      }

      if (domNode instanceof Element && domNode.name === 'th') {
        domNode.attribs.class =
          `${domNode.attribs.class || ''} font-semibold uppercase tracking-wide`.trim();

        domNode.attribs.style =
          `${domNode.attribs.style || ''}; border: 1px solid #ffffff; background-color: #0f172a; color: #ffffff;`.trim();

        if (!domNode.attribs.scope) {
          domNode.attribs.scope = 'col';
        }
      }

      if (domNode instanceof Element && domNode.name === 'td') {
        domNode.attribs.class =
          `${domNode.attribs.class || ''} align-top`.trim();

        domNode.attribs.style =
          `${domNode.attribs.style || ''}; border: 1px solid #ffffff; background-color: #334155; color: #ffffff;`.trim();
      }
    },
  };

  return <>{parse(htmlWithMiddleAd, options)}</>;
}
