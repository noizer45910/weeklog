import { readFileSync } from "node:fs"
import type { Element, Parent, Root } from "hast"
import { h } from "preact"
import type { VFile } from "vfile"
import { parse } from "yaml"
import type { QuartzComponent } from "./quartz/components/types"
import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"

const settings = parse(readFileSync("weeklog.yaml", "utf8")) ?? {}

// ── 테마 ──────────────────────────────────────
// 블로그 전체 설정은 weeklog.yaml, 글별 지정은 글 맨 위 속성의 `theme: lofi`.

const THEMES = ["crt", "lofi"] as const
type Theme = (typeof THEMES)[number]

function toTheme(value: unknown): Theme | undefined {
  const name = String(value ?? "")
    .trim()
    .toLowerCase()
  return THEMES.find((theme) => theme === name)
}

function loadSwitch(): { theme: Theme; force: boolean } {
  const theme = toTheme(settings.theme)
  if (!theme) {
    throw new Error(`weeklog.yaml 의 theme 은 crt 나 lofi 여야 합니다. 지금 값: ${settings.theme}`)
  }
  if (typeof settings.force !== "boolean") {
    throw new Error(
      `weeklog.yaml 의 force 는 true 나 false 여야 합니다. 지금 값: ${settings.force}`,
    )
  }
  return { theme, force: settings.force }
}

const site = loadSwitch()

/** 강한 스위치면 블로그 테마, 약한 스위치면 글에 적은 테마가 먼저다. */
function themeOf(value: unknown): Theme {
  return site.force ? site.theme : (toTheme(value) ?? site.theme)
}

// ── 사진 주사선 ───────────────────────────────
// 글 맨 위 속성의 `scanline: 20`(%)을 그 글의 사진에만 적용한다. crt 테마에서만 보인다.
// 적지 않으면 DEFAULT_SCANLINE, 0 이면 없음.
// 글자 쪽 주사선은 모든 글에서 같고, quartz/styles/themes/crt.scss 의 $text-scanline 에서 정한다.

const DEFAULT_SCANLINE = 20
const MAX_SCANLINE = 60

function scanlineOf(value: unknown): number {
  const text = String(value ?? "")
    .replace("%", "")
    .trim()
  const number = text === "" ? NaN : Number(text)
  if (!Number.isFinite(number)) return DEFAULT_SCANLINE
  return Math.min(Math.max(number, 0), MAX_SCANLINE)
}

/** 사진마다 `<span class="photo">` 로 감싼다. 테마가 테두리와 주사선을 여기에 그린다. */
function wrapPhotos(parent: Parent, scanline: number): void {
  parent.children = parent.children.map((child) => {
    if (child.type !== "element") return child
    const element = child as Element
    if (element.tagName !== "img") {
      wrapPhotos(element, scanline)
      return element
    }
    return {
      type: "element",
      tagName: "span",
      properties: { className: ["photo"], style: `--scanline:${scanline / 100}` },
      children: [element],
    } satisfies Element
  })
}

// ── 댓글 ──────────────────────────────────────
// giscus 를 쓴다. 두 ID 는 weeklog.yaml 에, 댓글창 색은 quartz/static/giscus/<테마>.css 에 있다.
// 글에만 나오고, 글 맨 위 속성에 `comments: false` 를 적은 글에는 나오지 않는다.

const REPO = "noizer45910/weeklog"
const CATEGORY = "Announcements"

function loadCommentIds(): { repoId: string; categoryId: string } | undefined {
  const repoId = String(settings.comments?.repoId ?? "").trim()
  const categoryId = String(settings.comments?.categoryId ?? "").trim()
  if (repoId === "" && categoryId === "") return undefined
  if (!repoId.startsWith("R_")) {
    throw new Error(`weeklog.yaml 의 repoId 는 R_ 로 시작해야 합니다. 지금 값: "${repoId}"`)
  }
  if (!categoryId.startsWith("DIC_")) {
    throw new Error(
      `weeklog.yaml 의 categoryId 는 DIC_ 로 시작해야 합니다. 지금 값: "${categoryId}"`,
    )
  }
  return { repoId, categoryId }
}

const commentIds = loadCommentIds()

const config = await loadQuartzConfig()
const siteUrl = `https://${config.configuration.baseUrl}`

/** 첫 화면·폴더 목록·태그 목록·404 가 아닌, 직접 쓴 글인지 */
function isPost({ slug = "", filePath = "" }: { slug?: string; filePath?: string }): boolean {
  return filePath.endsWith(".md") && !/(^|\/)index$/.test(slug) && !slug.startsWith("tags/")
}

/**
 * 댓글창 색 파일의 주소.
 * giscus.app 은 내 PC 의 파일을 읽지 못하므로, 미리보기에서는 주소 대신 파일 내용을 넘긴다.
 */
function commentStyle(theme: Theme, preview: boolean): string {
  if (!preview) return `${siteUrl}/static/giscus/${theme}.css`
  const css = readFileSync(`quartz/static/giscus/${theme}.css`)
  return `data:text/css;base64,${css.toString("base64")}`
}

const Comments: QuartzComponent = ({ ctx, fileData }) => {
  const { slug, frontmatter } = fileData
  const hidden = String(frontmatter?.comments).trim().toLowerCase() === "false"
  if (!commentIds || hidden || !isPost(fileData)) return null
  return h("div", {
    id: "giscus",
    class: "giscus",
    "data-repo": REPO,
    "data-repo-id": commentIds.repoId,
    "data-category": CATEGORY,
    "data-category-id": commentIds.categoryId,
    // 글의 주소(파일 이름)로 댓글을 찾는다. 미리보기와 공개 주소가 같은 댓글을 보여 준다.
    "data-mapping": "specific",
    "data-term": slug,
    "data-strict": "1",
    "data-reactions-enabled": "1",
    "data-emit-metadata": "0",
    "data-input-position": "bottom",
    "data-theme": commentStyle(themeOf(frontmatter?.theme), ctx.argv.serve),
    "data-lang": "ko",
    "data-loading": "lazy",
  })
}

// 페이지를 옮길 때마다 그 글의 댓글창을 새로 붙인다.
Comments.afterDOMLoaded = `
document.addEventListener("nav", () => {
  const box = document.querySelector(".giscus")
  if (!box) return
  const script = document.createElement("script")
  script.src = "https://giscus.app/client.js"
  script.async = true
  script.crossOrigin = "anonymous"
  Object.assign(script.dataset, box.dataset)
  box.replaceChildren(script)
})
`

config.plugins.transformers.push({
  name: "Weeklog",
  htmlPlugins: () => [
    () => (tree: Root, file: VFile) => {
      const { theme, scanline }: Record<string, unknown> = file.data.frontmatter ?? {}
      if (String(theme ?? "").trim() !== "" && !toTheme(theme)) {
        console.warn(
          `[weeklog] ${file.data.relativePath}: theme 값 "${theme}" 을(를) 알 수 없어 블로그 테마를 씁니다. (crt 또는 lofi)`,
        )
      }
      wrapPhotos(tree, scanlineOf(scanline))
    },
  ],
  externalResources: () => ({
    additionalHead: [
      (page) => h("meta", { name: "weeklog-theme", content: themeOf(page.frontmatter?.theme) }),
      // GitHub 의 댓글 모음에 적히는 원문 주소. 미리보기에서 달아도 공개 주소가 적힌다.
      (page) =>
        h("meta", { name: "giscus:backlink", content: encodeURI(`${siteUrl}/${page.slug}`) }),
    ],
  }),
})

export default config

// 글 아래 순서: 태그 → 댓글 → 최근 글
const { afterBody = [] } = (await loadQuartzLayout()).defaults
export const layout = await loadQuartzLayout({
  defaults: { afterBody: [...afterBody.slice(0, -1), Comments, ...afterBody.slice(-1)] },
})
