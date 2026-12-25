/*
  全站脚本。每一页共用的外框 src/layouts/BaseLayout.astro 在 <head> 里用 <script src="/assets/js/site.js" defer> 引入，
  文件放在 public/assets/js/，Astro 原样发布，不打包、不改写，注释也留着（样式表 site.css 生成网站时去掉注释，这个文件不去：
  它是 defer 加载的，不挡页面第一次显示，2026-12-23 代码审查后定）。
  每一页（主页、博客、实验室、404 页）都加载它，所以用到某个元素之前先看这一页有没有：页内的目录链接只有主页才有，
  卡片的配图只在主页和实验室目录页上有，别的页面上跳过。
  做七件事：
    1. 目录高亮（scrollspy）：滚到哪一节，左栏目录就高亮哪一项（只在主页；博客的页面上高亮 Blog，实验室的页面上高亮 Notes，由 BaseLayout 写好）；
    2. 手机等不能悬停的设备上，卡片滚进屏幕时自动播放配图动画；
    3. 手机和平板的顶栏：展开菜单，往下滚时隐藏，往上滚时出现；
    4. 深色和浅色模式的切换按钮；
    5. 回到顶部按钮（手机、平板和电脑上都有，出现的位置和滚多远出现各不一样）；
    6. Back to home 按钮（全部笔记页、博客列表、文章页、实验室目录和 404 页最上面）：回主页，回到离开主页时滚到的位置；
    7. 页面加载完以后才打开平滑滚动（点目录、回到顶部时用）。
  另有一段第 1、3 部分共用的“页内跳转”（写在第 1 部分前面，2026-12-22 加）：点目录这类页内链接时，记下正在跳去哪里；
  新打开带 # 的网址时，记下浏览器还在自己滚到那里（landing）。
  换页时的滑动动画不在这里：方向由 BaseLayout.astro <head> 里的小脚本判断，动画写在 site.css 的“换页动画”。
  2026-12-22 以前还有一件：在访客的浏览器里读论文数据、生成论文卡片（原来的第 1 部分）。现在论文卡片由
  src/pages/index.astro 在生成网站时直接写成 HTML，这一部分删了，后面几部分的编号都往前挪了一位。
*/

// ---------- 共用：页内跳转（第 1、3 部分用） ----------
// 点页内链接（左栏目录、手机菜单里的各节、文章里的脚注）时，浏览器把页面滚到那个位置；开着平滑滚动时要滚零点几秒到一秒多
// （2026-12-22 量的：电脑上从页面顶上点 Notes 约 0.65 秒，手机菜单里点 Blog 约 1 秒，长文章里点脚注约 1.4 秒）。
// 这段滚动是浏览器替人滚的，有两处要区别对待（2026-12-22 加）：
//   第 1 部分的目录高亮：一路上一直高亮要去的那一节，不把途中经过的节一个个闪过去；
//   第 3 部分的手机顶栏：不因为这段滚动是往下的就藏起来。菜单里点了某一节，停下来时那一节的标题正好在顶栏下面
//   （site.css 的 scroll-margin-top 给顶栏留了位置），顶栏藏起来的话，标题上面就空着一条。
// jumpTarget 是正在跳去的元素，没在跳时是 null。开始跳、跳完时各发一个自己起名的事件 jumpstart、jumpend，第 1 部分接住它们。
// 什么时候算跳完（2026-12-22 第四次检查后改成这样）：
//   - 浏览器发 scrollend 事件：这次滚动停了。不认 scrollend 的浏览器（Safari）退一步，150 毫秒没有新的 scroll 事件就算停了；
//   - 页面根本不用动（已经在那个位置，或者早就滚到底了）：浏览器既不发 scroll 也不发 scrollend，100 毫秒后还没动过就算跳完；
//   - 人自己动了滚轮、手指、键盘、鼠标：马上算跳完，之后的滚动是人滚的，目录高亮、顶栏照常跟着走；
//   - 最多 3 秒。
// 只有“点了页内链接”和“在地址栏里只改 # 后面的部分”（2026-12-23 加，见 setupJumps 最后）才算跳转。
// 刷新、浏览器的前进后退、打开带 # 的网址时，是浏览器自己把页面放到某个位置，按位置算就行
// （新打开带 # 的网址另有一条，见下面的 landing）。
// 第三次检查后的那一版只看“150 毫秒内有没有 scroll 事件”，还把网址里的 # 也当成跳转，第四次检查查出几个问题：
// 人跳完马上接着滚，整段都算在跳，顶栏不藏、高亮不跟；页面卡住一下，计时又提前算跳完；
// 刷新时网址里留着的旧 # 被当成一次跳转，高亮停在那一节，和刷新前不一样。
let jumpTarget = null;
let jumpMoved = false; // 这次跳转开始以后页面动过没有
let jumpQuiet = 0;     // 两个计时：判断“根本没动”的 100 毫秒，以及不认 scrollend 的浏览器判断“停了”的 150 毫秒
let jumpLimit = 0;     // 最多 3 秒的计时
let jumpFrame = 0;     // requestAnimationFrame 的编号，用 cancelAnimationFrame 取消
// landing：新打开一个带 # 的网址（别人发来的 /#notes，或者在文章页点左栏、菜单里的 Projects 回主页）以后，人还没动过。
// 这时浏览器自己把页面滚到那个元素，什么时候滚不一定：常常在 site.js 运行以后，有时在 load 以后，
// 字体、图片加载完改变了版面还会再滚一次。这段时间里浏览器怎么滚都不是人在滚：
//   第 1 部分的目录高亮一直留着 # 那一节，不把这一下当成“滚开了”；
//   第 3 部分的手机顶栏不因为这一下是往下滚就藏起来，停下来时标题正好在顶栏下面。
// 人一动（滚轮、手指、键盘、鼠标按下，和判断跳完用的是同一组事件），或者点了页内链接，就不再是 landing。
// 只管新打开：刷新、前进后退时浏览器还原的是离开时的位置，网址里的 # 可能早就过期了。在 setupJumps 里定下来。
// 第四次检查后的那一版只在 site.js 运行、加载完、切到前台这几个时候看那一节在不在屏幕里。浏览器晚一点才滚过去的话：
// 那一节当时不在屏幕里的，就没留住（比如 1920×1080 上的 Notes）；在屏幕里的（很高的窗口里的 Experience），起点记在了
// 浏览器滚之前，随后那一下几百 px 的滚动被当成人滚开了。两种情况高亮都落到了 Blog 上（第五次检查发现，同日改）
let landing = false;

// 网址里 # 后面的部分对应页面上的哪个元素，找不到时是 null。
// # 后面的部分可能是转义过的（比如中文标题生成的锚点），decodeURIComponent 还原以后再找；转义写错了会报错，当作找不到
function elementForHash(hash) {
  if (!hash || hash === '#') return null;
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

function startJump(target) {
  // 上一次跳转还没完又点了一次：把上一次的计时都取消，从头算
  clearTimeout(jumpQuiet);
  clearTimeout(jumpLimit);
  cancelAnimationFrame(jumpFrame);
  jumpTarget = target;
  jumpMoved = false;
  landing = false; // 点了页内链接：是人在操作了，不再是刚打开时浏览器自己滚
  // CustomEvent 是自己起名的事件，detail 里放要带过去的东西；dispatchEvent 把它发出去，
  // 用 addEventListener('jumpstart', …) 登记过的地方都会收到
  window.dispatchEvent(new CustomEvent('jumpstart', { detail: target }));
  // 100 毫秒后，再等到下一帧看一眼：浏览器每一帧先派发 scroll 事件，再运行 requestAnimationFrame 的回调，
  // 这时 jumpMoved 还是 false，说明页面一直没动，也不会有 scrollend 了，就算跳完。
  // 不直接在 100 毫秒时看：页面卡住的话，计时到了浏览器却还没来得及派发 scroll 事件，会误以为没动
  jumpQuiet = setTimeout(() => {
    jumpFrame = requestAnimationFrame(() => {
      if (jumpTarget === target && !jumpMoved) endJump();
    });
  }, 100);
  jumpLimit = setTimeout(endJump, 3000);
}

function endJump() {
  if (!jumpTarget) return; // 没在跳就什么也不做：滚轮、按键这些事件平时也会调用它
  clearTimeout(jumpQuiet);
  clearTimeout(jumpLimit);
  cancelAnimationFrame(jumpFrame);
  const target = jumpTarget;
  jumpTarget = null;
  window.dispatchEvent(new CustomEvent('jumpend', { detail: target }));
}

function setupJumps() {
  // 这一页是怎么打开的：performance.getEntriesByType('navigation')[0].type 是 navigate（新打开）、reload（刷新）
  // 或 back_forward（前进后退）；很老的浏览器没有这一条，当成新打开。
  // elementForHash 找不到元素时（网址里没有 #，或者 # 指的元素不存在）浏览器不会滚，也就不用管
  const entry = performance.getEntriesByType('navigation')[0];
  landing = (!entry || entry.type === 'navigate') && elementForHash(location.hash) !== null;
  document.addEventListener('click', (event) => {
    // closest 从被点的元素往外找最近的 <a>；a[href*="#"] 是“href 里含有 # 的链接”。
    // instanceof HTMLAnchorElement：只管 HTML 的链接（SVG 里的 <a> 没有下面要用的 origin、hash 这些属性）
    const link = event.target.closest('a[href*="#"]');
    if (!(link instanceof HTMLAnchorElement) || event.defaultPrevented) return;
    // 按着 Cmd、Ctrl 这些键点，或者用中键点，是在新标签页里打开，这一页不动
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    // 只有 # 后面不同、其余（协议和域名 origin、路径 pathname、? 后面的部分 search）都和这一页一样的，才是页内链接。
    // 主页以外的页面上左栏目录是 /#about，要先回主页，不算
    if (link.origin !== location.origin || link.pathname !== location.pathname || link.search !== location.search) return;
    const target = elementForHash(link.hash);
    if (target) startJump(target);
  });
  // 'onscrollend' in window：浏览器认不认 scrollend 事件（Chrome 114、Firefox 109 起认，Safari 还不认）
  const hasScrollEnd = 'onscrollend' in window;
  window.addEventListener('scroll', () => {
    if (!jumpTarget) return;
    jumpMoved = true;
    if (!hasScrollEnd) {
      // 不认 scrollend 的浏览器：每来一个 scroll 事件就把 150 毫秒的计时从头开始，到时间还没有新的滚动就算停了
      clearTimeout(jumpQuiet);
      jumpQuiet = setTimeout(endJump, 150);
    }
  }, { passive: true });
  if (hasScrollEnd) window.addEventListener('scrollend', endJump);
  // 人自己动了：滚轮（wheel）、手指碰到屏幕（touchstart）、按键（keydown：方向键、空格、Page Down 这些都会滚页面）、
  // 按下鼠标（pointerdown，比如去拖滚动条）。点链接时的 pointerdown、按回车的 keydown 都发生在 click 之前，
  // 不会把刚开始的跳转结束掉。capture: true 让事件在传到页面里的元素之前先到这里，元素里调用了 stopPropagation 也收得到；
  // passive: true 表示这里不会阻止滚动，浏览器不用等这段代码跑完再滚
  // 同一组事件也结束 landing（见前面）
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((type) => {
    window.addEventListener(type, () => {
      landing = false;
      endJump();
    }, { passive: true, capture: true });
  });
  // 只改地址栏里 # 后面的部分（比如在主页上把 /#about 改成 /#notes 再按回车）：同一页里换一节，没有点链接，上面的 click 收不到，
  // 浏览器直接滚过去，目录高亮只能按位置算。窗口高时 Notes 的标题滚到底也到不了判定线，高亮落到了 Blog（2026-12-23 代码审查时发现）。
  // Navigation API 的 navigate 事件在每次跳转之前发出（点链接、改地址栏、脚本改网址都算）：hashChange 是 true 表示只换了 # 后面的部分；
  // navigationType 是 traverse 的是浏览器的前进后退，照旧按位置算；点页内链接时 click 已经先开始了同一个跳转（target === jumpTarget），
  // 不再开始一次。没有 Navigation API 的浏览器，window.navigation?. 得到 undefined，不登记，照旧按位置算
  window.navigation?.addEventListener('navigate', (event) => {
    if (!event.hashChange || event.navigationType === 'traverse') return;
    const target = elementForHash(new URL(event.destination.url).hash);
    if (target && target !== jumpTarget) startJump(target);
  });
}

// ---------- 1. 目录高亮（scrollspy） ----------
function setupScrollspy() {
  // 左栏目录和手机顶栏菜单里的页内链接一起高亮（菜单里的是从目录复制的，见第 3 部分）。
  // [href^="#"] 是属性选择器：href 以 # 开头的链接，也就是跳到本页某一节的链接。
  // 主页以外的页面上目录链接都要先回主页（/#about），一个页内链接也没有，就不用做高亮
  const tocLinks = [...document.querySelectorAll('.toc a[href^="#"], .topbar-menu a[href^="#"]')];
  const sections = [...document.querySelectorAll('main section[id]')];
  if (!tocLinks.length || !sections.length) return;
  const last = sections[sections.length - 1]; // 最后一节（现在是 Blog，没有文章时是 Notes）

  // 高亮哪一节，分两层（2026-12-22 全站检查后改成这样）：
  //   1. 按位置算（下面的 sectionAt）：只看各节现在在哪，不看网址的 #。往下滚时算出来的节只会往后走，往上滚只会往前走。
  //   2. 页内跳转（点目录、菜单里的某一节，见前面“页内跳转”）：跳的途中一直高亮要去的那一节；
  //      停下来以后，那一节的标题还在屏幕里，就继续留着它（held），哪怕按位置算是别的节：
  //      窗口很高时点 Experience，页面滚到底就停了，按位置算是最后一节，可人要看的是 Experience。
  //      之后要从停下的地方滚开一段（屏幕高度的 25%，最多 200px），而且按位置算的节在滚动的方向上：
  //      往下滚时在它后面、往上滚时在它前面，才换，所以高亮不会往回跳；按位置算的节和它一样时也不用再留着。
  //      第四次检查前是滚动方向对上就换：窗口很高时按位置算的节常常已经在后面，往下滚 3px 高亮就跳走了。
  //      新打开带 # 的网址（别人发来的 /#notes）时也这样留着那一节，见最后的“新打开带 # 的网址”。
  // 同一天早些时候，按位置算的时候还读网址的 #：# 那一节的标题在屏幕顶端到 base（见下面）之间，就高亮它。
  // 判定线下移以后，标题在 base 和判定线之间时按位置算的是后面一节，一进 base 又被拉回 # 那一节，
  // 很高的窗口上往上滚时高亮来回跳；滚开以后网址里的 # 还留着、还在起作用，有的节一次也轮不到。复查时发现，改成了现在这样。

  // 按位置算现在该高亮哪一节，返回那一节的 <section> 元素：
  //  - 在页面最上面：第一节。
  //  - 快到页面底部（已经滚到底，或者最后一节的标题已经进了屏幕的上半部分）：最后一节。
  //    最后一节比屏幕矮，页面滚到底时它的标题也到不了判定线那么高。没有这一条的话，Blog 已经占了大半个屏幕，
  //    目录还停在 Notes，从博客回到主页时最明显（2026-12-21 本人发现，以前只在滚到最底下时才换成最后一节）。
  //  - 其余时候：标题已经越过判定线的最后一节，也就是正在读的那一节。
  //    2026-12-22 改成每次直接按位置算。原来用 IntersectionObserver 记“最近一次进入判定带（屏幕 20%–25% 那一条）的那一节”，
  //    判定带只有屏幕高度的 5%，比两节之间的空白还窄：刷新后还原位置、快速拖滚动条这种一下跳过去的滚动，
  //    判定带正好落在空白里时没有哪一节“进入”，高亮就停在原来那一节（刚打开时是 About）。
  function sectionAt() {
    const y = window.scrollY;
    const screen = window.innerHeight; // 屏幕（窗口里能看到网页的部分）有多高
    const maxScroll = document.documentElement.scrollHeight - screen; // 页面最多能往下滚多远
    if (y < 2) return sections[0];
    // getBoundingClientRect().top 是元素的上边缘离屏幕顶端多远，滚出屏幕上方时是负数
    if (y >= maxScroll - 2 || last.getBoundingClientRect().top < screen / 2) return last;
    // base：平时的判定线，在屏幕高度的 25% 处，但最低不超过离顶端 270px（1080px 高的窗口的 25%）。
    // 窗口很高时（比如 2400px 高的竖放显示器），25% 处会越过下一节的标题，点了目录某一项却高亮了下一项，
    // 刚开始往下滚高亮就跳到第二节。Math.min 取两个数里小的那个，常见的窗口高度（1080px 以下）不受影响
    const base = Math.min(screen * 0.25, 270);
    // 判定线 line：平时就是 base。
    // 窗口很高、页面又不够长时（比如 2560×1440 的显示器），页面滚到底时倒数第二节（Notes）的标题还在 base 下面，
    // 按固定的判定线它一次也轮不到，高亮从 Projects 直接跳到最后一节（2026-12-22 全站检查时发现，窗口 1250px 以上高就会这样）。
    // 这时让判定线随着往下滚匀速下移：先定一个“最晚要轮到倒数第二节”的滚动位置 turn，
    // 判定线在页面最上面时是 base，滚到 turn 时正好碰到倒数第二节的标题；前面几节也都按顺序、比原来早一点轮到。
    // turn 比最后一节开始高亮的位置（lastStart）早 gap，往下滚时倒数第二节至少高亮这么一段：
    // gap 取“平均每节分到的滚动距离”和屏幕高度的 10% 里小的那个。
    // 常见的窗口（1920×1080、1512×982 这些）倒数第二节本来就轮得到，下面的 if 不成立，判定线不动，和原来一样
    let line = base;
    const prev = sections[sections.length - 2]; // 倒数第二节（现在是 Notes）
    if (prev) {
      // 两节的上边缘在整个页面里的位置：屏幕里的位置加上已经滚过的距离
      const prevDocTop = prev.getBoundingClientRect().top + y;
      const lastDocTop = last.getBoundingClientRect().top + y;
      // 最后一节从哪个滚动位置开始高亮：滚到底，或者它的标题进了屏幕上半部分（和上面那条一致），取早的那个
      const lastStart = Math.min(maxScroll - 2, lastDocTop - screen / 2);
      const gap = Math.min(lastStart / sections.length, screen * 0.1);
      const turn = lastStart - gap;
      // 判定线不动的话，倒数第二节要滚到 prevDocTop − base 才轮到。比 turn 还晚，就让判定线下移：
      // 滚到 turn 时，倒数第二节的标题在屏幕上 prevDocTop − turn 处，判定线正好移到那里
      if (turn > 0 && prevDocTop - base > turn) {
        line = base + (prevDocTop - turn - base) * (y / turn);
      }
    }
    // 从上往下看每一节，上边缘已经到了判定线以上的，就记下它：后面的会覆盖前面的，最后留下的是越过判定线的最后一节。
    // 一节也没越过时（屏幕很高，第一节的标题还在判定线下面）就是第一节
    let found = sections[0];
    sections.forEach((section) => {
      if (section.getBoundingClientRect().top <= line) found = section;
    });
    return found;
  }

  let held = null; // 跳完以后留着高亮的那一节，没有时是 null
  let heldY = 0;    // 开始留着它的时候页面滚到了哪里
  let width = window.innerWidth; // 上一次的窗口宽度，resize 时比较用

  function render(section) {
    tocLinks.forEach((link) => link.classList.toggle('active', link.hash === '#' + section.id));
  }

  function hold(section) {
    held = section;
    heldY = window.scrollY;
  }

  function update() {
    // 跳的途中：高亮要去的那一节（includes 看它是不是目录里的某一节；跳到脚注这类别的锚点时照常按位置算）
    if (jumpTarget && sections.includes(jumpTarget)) {
      render(jumpTarget);
      return;
    }
    const here = sectionAt();
    if (held) {
      // 刚打开带 # 的网址、人还没动（landing，见前面“页内跳转”）：浏览器自己在滚，不算滚开，起点跟着挪到现在的位置；
      // 这段时间也一直留着、不放开：浏览器在 load 以后才滚过去的话，第 7 部分已经打开了平滑滚动，这一下要滑几百毫秒，
      // 途中会经过那一节；按位置算正好是那一节时放开的话，滑到底高亮就落到别的节（比如 Blog）
      // （同日修好以后的验证发现：正式版上 144 次里还错 8 次，加了 !landing 以后 144 次全对）
      if (landing) heldY = window.scrollY;
      // indexOf 是在 sections 里排第几（从 0 数），用来比较先后
      const h = sections.indexOf(held);
      const i = sections.indexOf(here);
      const moved = window.scrollY - heldY; // 从停下的地方往下滚了多远，往上滚是负数
      const far = Math.min(window.innerHeight * 0.25, 200); // 要滚开多远：屏幕高度的 25%，最多 200px
      if (!landing && (i === h || (moved > far && i > h) || (moved < -far && i < h))) held = null;
    }
    render(held || here); // ||：held 是 null 时用 here
  }

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', () => {
    // 宽度变了，版面跟着变：不再留着跳过去的那一节，重新按位置算。
    // 只变高度（手机地址栏伸缩、把窗口拉高拉矮）时还留着：窗口很高时判定线跟着窗口高度变，
    // 不留着的话，页面一点没动高亮也会跳到别的节（第四次检查发现）
    if (window.innerWidth !== width) {
      width = window.innerWidth;
      held = null;
    }
    update();
  });
  // 开始跳：马上高亮要去的那一节。已经在页面底部时点目录，页面不用滚，也没有 scroll 事件，靠这里和下面的 jumpend 更新
  window.addEventListener('jumpstart', update);
  // 跳完了：要去的那一节的标题还在屏幕里（离顶端 −1px 到屏幕高度之间，−1 给小数取整留点余地），就留着它
  window.addEventListener('jumpend', (event) => {
    const target = event.detail;
    if (sections.includes(target)) {
      const top = target.getBoundingClientRect().top;
      if (top >= -1 && top < window.innerHeight) hold(target);
      else held = null;
    }
    update();
  });
  // 新打开带 # 的网址（比如别人发来的 /#notes，或者在文章页点左栏的 Projects）：浏览器自己把页面滚到那一节。
  // 窗口很高、或者那一节在页面最下面时，页面滚到底也没法让它的标题到顶上，按位置算是最后一节，可人要看的是 Notes，
  // 所以和点了目录一样留着它。浏览器什么时候滚不一定（见前面的 landing），所以不看它现在在哪，直接留着：
  // 人动之前一直留着、起点跟着页面挪（见 update），人一动才从那里开始算滚开了多远。
  // 第四次检查后的那一版在这里先看那一节的标题在不在屏幕里，加载完、切到前台时再看一次，
  // 浏览器晚一点才滚过去的话就留不住，或者起点记早了（第五次检查发现）
  if (landing) {
    const target = elementForHash(location.hash);
    if (sections.includes(target)) hold(target);
  }
  update();
}

// ---------- 2. 手机上自动播放配图 ----------
function autoplayThumbs() {
  // matchMedia('(hover: hover)') 判断主要输入设备能不能悬停：鼠标能，手指不能。能悬停就不需要自动播放。
  // 卡片（连同配图）都是生成网站时写好的 HTML，脚本运行时已经在页面里，直接找就行；博客的页面上没有配图，下面什么也不做。
  // 实验室目录页的卡片也有 .thumb（里面是 canvas 画的预览图），一样会加上 is-live，但没有样式用到它，不起作用
  if (window.matchMedia('(hover: hover)').matches) return;
  // 卡片有 60% 露在屏幕里时开始播，整张滚出屏幕才停（2026-12-22 改）。
  // threshold 是“露出多少时通知我”：[0, 0.6] 表示刚露出一点（或刚完全离开）、露出 60% 这两个时刻各通知一次。
  // intersectionRatio 是此刻露出的比例（0 到 1）；isIntersecting 是“有没有露出”，露出 1px 也算。
  // 原来写的是 toggle('is-live', entry.isIntersecting)，60% 的门槛没起作用：卡片刚露出一条边就开始播，
  // 飞点、换衣这些只播一次的动画，等卡片整个滚进来时已经播了一半。
  // 露出不到 60% 时不停：卡片往外滚了一点又滚回来，动画不会从头再来一遍
  const liveObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.intersectionRatio >= 0.6) entry.target.classList.add('is-live');
      else if (!entry.isIntersecting) entry.target.classList.remove('is-live');
    });
  }, { threshold: [0, 0.6] });
  document.querySelectorAll('.thumb').forEach((thumb) => liveObserver.observe(thumb.closest('.card')));
}

// ---------- 3. 手机和平板的顶栏 ----------
// 顶栏只在宽度 ≤ 960px 时显示（由 CSS 决定）。这里做三件事：
//   a. 菜单：从左栏复制目录，点 Menu 展开或收起（联系方式不复制，菜单里只放各节的导航，本人要求，2026-12-22）；
//   b. 往下滚时把顶栏藏起来，往上滚时拿回来（页内跳转的途中不藏）；
//   c. 页头的大名字被顶栏盖住以后，顶栏左边才显示名字（主页以外的页面在窄屏时没有页头，一打开就显示）。
function setupTopbar() {
  const bar = document.querySelector('.topbar');
  const button = bar.querySelector('.menu-button');
  const menu = document.getElementById('topbar-menu');
  // 顶栏高度写在 CSS 变量 --topbar-height 里，JS 读同一个值，改高度只改 CSS 一处（变量要留在 site.css 的 :root 上）。
  // || 56：读不到这个变量时（比如 site.css 没加载成功），parseFloat 得到 NaN，就用 56（要和 site.css 里的值一样）。
  // 2026-12-22 加：原来没有后备值，NaN 让下面 c 的 IntersectionObserver 报错，后面几部分全都不运行了
  const barHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-height')) || 56;
  // 顶栏显示的条件，和 site.css 里的 @media (max-width: 960px) 一致；matches 为 true 表示现在是窄屏
  const narrow = window.matchMedia('(max-width: 960px)');

  // a. 菜单内容直接复制左栏：cloneNode(true) 把元素连同里面的内容一起复制。
  //    左栏目录加了项（比如有文章以后的 Blog），菜单里自动就有。
  //    2026-12-22 以前还复制了一份联系方式（.social），本人要求菜单里只放导航，删了
  menu.append(document.querySelector('.toc ol').cloneNode(true));
  // Menu 按钮在 HTML 里先藏着（hidden）：没有 JavaScript 时菜单是空的、也打不开，按钮只会让人白点。
  // 菜单有了内容、下面也接上了开关，才把它显示出来（2026-12-22 改，和深浅色按钮同一做法）
  button.hidden = false;

  // 菜单开没开记在这个变量里。菜单不用 hidden 属性了（hidden 没法做动画），所以不能再读 menu.hidden
  let menuOpen = false;
  function setMenu(open) {
    menuOpen = open;
    button.setAttribute('aria-expanded', String(open)); // 告诉读屏软件菜单开没开；CSS 也按它换图标
    // JS 只负责加上或去掉 .is-open 类，展开、收起的动画由 site.css 里的 transition 完成
    menu.classList.toggle('is-open', open);
  }
  button.addEventListener('click', () => setMenu(!menuOpen));
  // 这几种情况都收起菜单：点了顶栏里的任何链接（菜单里的各节、左边的名字）、按到顶栏外面、按 Esc、用 Tab 键把焦点移出顶栏
  bar.addEventListener('click', (event) => {
    if (event.target.closest('a')) setMenu(false);
  });
  // focusout：焦点离开顶栏里的某个元素时触发（会从里面的元素一路“冒泡”到 bar）。
  // event.relatedTarget 是焦点要去的那个元素：它不在顶栏里，说明用 Tab 走出了菜单，焦点要落到菜单盖住的地方（主页上是页头的链接，别的页面上是最上面的 ← Back to home 这类返回按钮），
  // 菜单开着的话人就看不到焦点在哪，所以收起来（2026-12-22 加）。
  // relatedTarget 是 null 时不收：切到别的窗口、点菜单里的空白处，焦点没有去处，菜单应该留着
  bar.addEventListener('focusout', (event) => {
    if (menuOpen && event.relatedTarget && !bar.contains(event.relatedTarget)) setMenu(false);
  });
  // 用 pointerdown（手指或鼠标一按下就触发）而不用 click：
  // iOS Safari 上点普通文字这类不可点击的地方，document 不一定收得到 click
  document.addEventListener('pointerdown', (event) => {
    if (menuOpen && !bar.contains(event.target)) setMenu(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menuOpen) {
      setMenu(false);
      button.focus(); // 焦点回到按钮，用键盘操作的人不会迷路
    }
  });

  // b. 比较这次和上次的滚动位置，判断往哪个方向滚
  let lastY = window.scrollY;
  let resizedAt = 0; // 上次窗口宽度变化的时间
  let lastWidth = window.innerWidth;
  // 只看宽度（2026-12-22 改）：手机上一开始往下滚、往上滚，浏览器就收起、放出地址栏，窗口变高变矮，也会发 resize。
  // 原来不分宽高，这一刻的滚动正好被当成拖动窗口忽略掉：顶栏要晚 0.3 秒才藏起来，往上轻轻一扫时还可能不出来。
  // 只变高度时文字不重新排版，不会有下面说的自动调整滚动位置
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    resizedAt = performance.now();
  });
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    // 两种滚动只记位置、不动顶栏：
    //   宽屏上的滚动：这时顶栏看不见，不该记下“藏起来”，否则把窗口拖窄后顶栏一直不出来；
    //   窗口宽度刚变过（拖动窗口、转屏）时的滚动：文字重新排版后，浏览器会自动调整滚动位置，让你正在看的内容留在原处
    //   （scroll anchoring），这不是人在滚，不能当成往下滚把顶栏藏掉。
    if (!narrow.matches || performance.now() - resizedAt < 300) {
      lastY = y;
      return;
    }
    // 页内跳转的途中（点了菜单里的某一节、文章里的脚注，见前面“页内跳转”）：顶栏留在屏幕上，
    // 停下来时标题正好在顶栏下面。原来往下跳一下顶栏就藏起来了，标题上面空着一条（2026-12-22 检查时发现）。
    // 新打开带 # 的网址、人还没动时（landing，比如在文章页的菜单里点 Notes 回到主页）也一样：浏览器自己滚过去，顶栏不藏
    if (jumpTarget || landing) {
      bar.classList.remove('is-hidden');
      lastY = y;
      return;
    }
    if (Math.abs(y - lastY) < 6) return; // 变化太小先不管，免得手指轻微抖动时顶栏闪来闪去
    // 往下滚就藏起来；但在页面最上面一段、或者菜单开着时不藏
    bar.classList.toggle('is-hidden', y > lastY && y > barHeight && !menuOpen);
    lastY = y;
  }, { passive: true });
  // 用 Tab 键把焦点移到顶栏里时，顶栏要出来，不然焦点会落在看不见的地方
  bar.addEventListener('focusin', () => bar.classList.remove('is-hidden'));
  // 窗口宽度跨过 960px 时（在电脑上把窗口拖窄或拖宽），顶栏回到刚出现时的样子：显示出来，菜单收起
  narrow.addEventListener('change', () => {
    bar.classList.remove('is-hidden');
    setMenu(false);
  });

  // c. rootMargin 把观察区域的上边缘往下移一个顶栏的高度：大名字一钻到顶栏底下，就算“看不见了”。
  //    姓名在主页上是 <h1>，在别的页面上是 <p>（那些页面各有自己的 <h1>：文章页是文章标题，文章列表页是 Blog，
  //    实验室各页是自己的标题，404 页是 Page not found），两处都有 class="name"，所以按 class 找。
  //    主页以外的页面上窄屏时整个页头都不显示（site.css 的 .subpage），大名字看不见，这里总是加上 .show-name；
  //    不过那些页面上的顶栏名字由 CSS 直接显示，不等这里，页面一出来就有。
  //    回调一次可能收到好几条记录（滚得很快、刚开始观察时），按时间先后排，最后一条才是现在的状态；
  //    2026-12-23 以前写成 ([entry]) 只看第一条，可能按过时的状态显示或藏起名字（代码审查时发现）
  new IntersectionObserver((entries) => {
    const entry = entries[entries.length - 1];
    bar.classList.toggle('show-name', !entry.isIntersecting);
  }, { rootMargin: `-${barHeight}px 0px 0px 0px` }).observe(document.querySelector('.side .name'));
}

// ---------- 4. 深色和浅色模式 ----------
// 用哪套配色由 <html data-theme="light 或 dark"> 决定，site.css 按这个属性换一组颜色变量。
// 页面刚打开时，BaseLayout.astro <head> 里那段小脚本已经定好了 data-theme（访客选过的，或者跟系统设置）。
// 这里管切换按钮和之后的变化。按钮有两到三个：电脑上在左栏底部（实验室的页面没有左栏，在右栏最上面一行），
// 手机和平板上在顶栏，CSS 按宽度只显示一个，所以每次都把所有按钮一起更新。
function setupTheme() {
  const root = document.documentElement; // 就是 <html> 元素
  const buttons = document.querySelectorAll('.theme-toggle');
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)'); // 系统现在是不是深色
  const themeColors = document.querySelectorAll('meta[name="theme-color"]');

  // 访客的选择存在 localStorage 里（浏览器给每个网站的一小块存储，关掉浏览器也还在），键名是 theme。
  // 浏览器禁用了本地存储时读写都会报错：读不到就当没选过，存不进就只在这次打开时有效
  function savedTheme() {
    try { return localStorage.getItem('theme'); } catch { return null; }
  }
  function saveTheme(theme) {
    try {
      // 选的和系统设置一样，就把记录删掉：以后系统在深浅色之间切换时，页面跟着变。
      // (theme === 'dark') === systemDark.matches 的意思是“选的是深色”和“系统是深色”同真或同假
      if ((theme === 'dark') === systemDark.matches) localStorage.removeItem('theme');
      else localStorage.setItem('theme', theme);
    } catch { /* 存不进也没关系 */ }
  }

  // 让按钮和地址栏颜色对上现在的主题，页面本身不动
  function syncControls(theme) {
    const dark = theme === 'dark';
    buttons.forEach((button) => {
      // aria-pressed="true" 表示“深色模式：开”，读屏软件会读出开关状态；CSS 也按它换图标
      button.setAttribute('aria-pressed', String(dark));
      button.title = dark ? 'Switch to light mode' : 'Switch to dark mode'; // 鼠标停在按钮上时的提示
    });
    // 手机浏览器地址栏的颜色改成现在的面板色（和手机顶栏一样）。getComputedStyle 读的是此刻生效的 CSS 变量值
    const panel = getComputedStyle(root).getPropertyValue('--panel').trim();
    themeColors.forEach((meta) => { meta.content = panel; });
  }

  // 换主题：页面换一套配色，按钮和地址栏颜色跟着变
  function applyTheme(theme) {
    // 先关掉所有过渡（site.css 的 .no-transitions），换完颜色再打开：
    // 读一次 offsetWidth 会逼浏览器马上按新颜色把样式算完，这时过渡是关着的，所以不会有元素慢慢变色
    root.classList.add('no-transitions');
    root.dataset.theme = theme;
    void document.body.offsetWidth; // void 表示只要“读一次”这个动作，不用读出来的值
    root.classList.remove('no-transitions');
    syncControls(theme);
  }

  buttons.forEach((button) => {
    button.hidden = false; // HTML 里先藏着（没有 JS 时按钮点了也没用），这里才显示
    button.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      saveTheme(next);
      // 整页淡入淡出（View Transitions）：浏览器先给旧页面拍一张快照，等回调函数换好颜色，再从旧画面渐变到新画面。
      // 旧浏览器没有 document.startViewTransition，或者系统设置了“减少动态效果”，就直接换
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (document.startViewTransition && !reduceMotion) {
        // 动画被浏览器跳过时（比如页面正好被切到后台），换颜色照常完成，但 ready 这个 promise 会以失败告终；
        // 没人接住的失败 promise 会在控制台报 Uncaught (in promise)，所以接一个什么也不做的 catch（2026-12-22 加）
        document.startViewTransition(() => applyTheme(next)).ready.catch(() => {});
      } else {
        applyTheme(next);
      }
    });
  });

  // 系统在深浅色之间切换时（比如设成了日落后自动变深），没手动选过的访客跟着变
  systemDark.addEventListener('change', () => {
    if (!savedTheme()) applyTheme(systemDark.matches ? 'dark' : 'light');
  });

  // 现在该用哪套配色：选过的用选的，没选过（或者记录不对）跟系统。和 <head> 里那段小脚本的规则一样
  function currentTheme() {
    const saved = savedTheme();
    if (saved === 'light' || saved === 'dark') return saved;
    return systemDark.matches ? 'dark' : 'light';
  }
  // 页面上的配色和该用的不一样时才换
  function syncTheme() {
    const theme = currentTheme();
    if (root.dataset.theme !== theme) applyTheme(theme);
  }
  // 从往返缓存（bfcache）里还原的页面（2026-12-22 加）：浏览器的后退、Back to home 回到的页面，可能是离开时冻结起来的那一份，
  // 配色还是离开时的。在文章页切换过深浅色再回主页，主页就和刚选的对不上（连同按钮的图标、地址栏的颜色）。
  // pageshow 在页面每次显示时触发，persisted 为 true 表示是从缓存里还原的；它比 pagereveal 早，换页动画拍到的已经是改好的颜色
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) syncTheme();
  });
  // 同一个浏览器的另一个标签页里切换了深浅色：localStorage 变了，别的标签页会收到 storage 事件，跟着变（2026-12-22 加）。
  // key 是变了的那一项的键名；整个存储被清空时是 null
  window.addEventListener('storage', (event) => {
    if (event.key === 'theme' || event.key === null) syncTheme();
  });

  // 页面刚打开：<head> 里那段小脚本已经换好了配色，这里只设好按钮和地址栏颜色。
  // 不用 applyTheme：配色没变，不必再关一次过渡、逼浏览器重算一遍样式（2026-12-22 改）
  syncControls(root.dataset.theme === 'dark' ? 'dark' : 'light');
}

// ---------- 5. 回到顶部按钮 ----------
// 往下滚过一段距离后，右下角出现按钮，点一下回到页面最上面。按钮放在哪里由 site.css 的 .back-to-top 定。
// 滚多远出现，两种设备不一样（本人要求按设备定一个合适的距离，2026-12-21）：
//   手机和平板（宽度 ≤ 960px）：滚过一屏。页面是一长列，主页的页头（照片、姓名、链接）整个滚出屏幕以后才需要它
//   （主页以外的页面在窄屏时没有页头，也按一屏算）。
//   电脑：滚过 600px，屏幕很矮时最多一屏。电脑屏幕高、主页只有两三屏长，等滚过一整屏才出现就太晚了：
//     1920×1080 的显示器上主页一共只能往下滚约 1610px，滚过一屏（1080px）时已经滚了三分之二
//     （2026-12-22 量的；12-21 加这个按钮时只有约 1160px，后来文章发布、主页多了 Blog 一节）。
//     滚到 600px 时 About 和第一篇论文都已经滚出屏幕；左栏的目录一直看得见，按钮只是多一个快捷方式。
// 想早一点或晚一点出现，改下面的 600，或者把手机的 window.innerHeight 换成 window.innerHeight * 0.5 这类值。
const DESKTOP_SHOW_AFTER = 600;

function setupBackToTop() {
  const button = document.querySelector('.back-to-top');
  if (!button) return;
  button.hidden = false; // 有 JavaScript 按钮才有用，所以到这里才拿掉 hidden

  // matchMedia 在脚本里用和 CSS 一样的媒体查询，.matches 是现在成不成立。断点和 site.css 一样是 960px
  const narrow = window.matchMedia('(max-width: 960px)');

  // classList.toggle 的第二个参数为 true 时加上这个类，为 false 时去掉。
  // Math.min 取两个数里小的那个：电脑窗口矮到不足 600px 时，滚过一屏就出现
  function update() {
    const showAfter = narrow.matches ? window.innerHeight : Math.min(DESKTOP_SHOW_AFTER, window.innerHeight);
    button.classList.toggle('is-visible', window.scrollY > showAfter);
  }
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update); // 转屏、拖动窗口大小后，屏幕高度和设备类型可能变了
  update();

  button.addEventListener('click', () => {
    // 不写 behavior，就按 CSS 里 html 的 scroll-behavior 来：页面加载完以后是平滑滚动（第 7 部分），系统开了“减少动态效果”时直接跳到顶
    window.scrollTo({ top: 0 });
    // 回到顶部后按钮会藏起来，键盘焦点不能留在看不见的按钮上，要移到页面最上面的一个控件：
    //   手机和平板上是顶栏的 Menu 按钮；电脑上没有顶栏，是左栏的第一个链接（主页上是目录的 About，文章页上是姓名）。
    //   电脑上实验室的页面不显示左栏，.side a 藏着，focus() 不起作用，焦点留在按钮上（2026-12-23 代码审查时发现，暂时没改）。
    // preventScroll: true 只移动焦点，不要为了让它出现在屏幕里再滚一次。?. ：找不到这个元素时什么也不做
    const first = narrow.matches ? document.querySelector('.menu-button') : document.querySelector('.side a');
    first?.focus({ preventScroll: true });
  });
}

// ---------- 6. 回主页按钮 ----------
// 全部笔记页、博客列表、文章页、实验室目录和 404 页最上面的 ← Back to home（HTML 里写了 data-back-home 的链接：
// src/pages/notes/index.astro、src/pages/blog/ 里的两个页面、src/lab/optimization/LabPage.astro、src/pages/404.astro）。
// 点了回主页，而且回到离开主页时滚到的位置（本人要求，2026-12-21。原来是“回上一页”：在列表里翻过几页，就要点几次才回得去）：
//   这个标签页里之前打开过主页的：退回最近的那一条主页记录，等于连按几次浏览器的后退，中间的列表页、文章页一起跳过。
//     浏览器退回一条记录时会还原那一页原来滚到的位置：从主页 Blog 一节点进来的，回到 Blog 一节。
//   直接打开的（从别的网站点进来、在新标签页里打开、自己输入网址）：标签页里没有可以退回的主页，
//     就照链接的 href 打开主页 /，从最上面开始看。
// 没有 JavaScript 时，链接也是照 href 走。“先写一个能用的普通链接，再用脚本把它变得更好”，叫渐进增强（progressive enhancement）
function setupHomeLinks() {
  const links = document.querySelectorAll('a[data-back-home]');
  if (!links.length) return;
  // 记下这一页里有没有点过页内链接（比如脚注）：点过的话网址的 # 变了，会发 hashchange。下面 backToHome 的后备做法要用
  window.addEventListener('hashchange', () => { movedWithinPage = true; });
  links.forEach((link) => {
    link.addEventListener('click', (event) => {
      // 按着 Cmd、Ctrl、Shift、Option 点，或者用中键点，是想在新标签页、新窗口里打开：交给浏览器照 href 处理
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      // 双击：第二下的 click 事件 detail 是 2（连着点了几下），第一下已经在回主页了，这一下什么也不做，
      // 也用 preventDefault() 拦住链接本来的跳转（2026-12-23 加）。用键盘按回车触发的 click，detail 是 0，不受影响
      if (event.detail > 1) {
        event.preventDefault();
        return;
      }
      // backToHome() 退回去了，就用 preventDefault() 取消链接本来的跳转；没退成就什么也不做，照 href 走
      if (backToHome()) event.preventDefault();
    });
  });
}

// 这一页里点过页内链接没有（setupHomeLinks 里记）
let movedWithinPage = false;

// 一个网址是不是主页：路径是 /。/#blog、/#notes 也算，# 后面的部分只是同一页里的位置
function isHomeUrl(url) {
  if (!url) return false; // 浏览器有时不给出某条记录的网址（是 null），当作不是主页
  const parsed = new URL(url);
  return parsed.origin === location.origin && parsed.pathname === '/';
}

// 退回这个标签页里最近的一条主页记录。退成了返回 true；没有可以退回的主页记录，返回 false
function backToHome() {
  // Navigation API（Chrome、Edge 和较新的 Safari、Firefox 有）：
  //   navigation.entries() 是这个标签页的历史记录里、和当前页连在一起的本站页面，从旧到新排；
  //   navigation.currentEntry.index 是当前这一页在里面的位置。
  // 从当前往前找第一条主页的记录，也就是最近一次离开主页的那一条，浏览器记着它当时滚到的位置
  if (window.navigation?.currentEntry) {
    const entries = navigation.entries();
    const current = navigation.currentEntry.index;
    for (let i = current - 1; i >= 0; i--) {
      if (isHomeUrl(entries[i].url)) {
        // navigation.traverseTo(key) 直接走到历史记录里的那一条（key 是每条记录自己的编号），和连按几次浏览器的后退一样，
        // 中间的几页不会一页页地闪过。2026-12-23 以前用 history.go(i - current)：它说的是“往回退几步”，双击时两下各退几步，
        // 一下退过了主页（代码审查时发现）。traverseTo 说的是“去哪一条”，正在去那一条时再叫一次，浏览器只走一次。
        // 它返回两个 Promise：committed（换好页）、finished（全部做完），被别的跳转打断时会变成失败，
        // .catch(() => {}) 接住，免得控制台报“Uncaught (in promise)”
        const traversal = navigation.traverseTo(entries[i].key);
        traversal.committed.catch(() => {});
        traversal.finished.catch(() => {});
        return true;
      }
    }
    return false; // 前面没有主页的记录：是直接打开的
  }
  // 没有 Navigation API 的浏览器只能看上一页：document.referrer 是从哪个网址点进来的，是主页就后退一步。
  // 在列表里翻过页再点，上一页不是主页，就照 href 打开主页（回到最上面，不还原位置）。
  // history.length > 1：新标签页里打开的，历史记录只有当前这一条，没有可以退回的。
  // movedWithinPage：在这一页里点过页内链接的话，上一条记录是同一页的另一个位置，后退一步回不到主页，也照 href 打开主页（2026-12-22 加）
  if (isHomeUrl(document.referrer) && history.length > 1 && !movedWithinPage) {
    history.back();
    return true;
  }
  return false;
}

// ---------- 7. 平滑滚动 ----------
// 点目录跳到某一节、点回到顶部按钮时，页面是平滑地滚过去的，靠的是 site.css 里 html.smooth-scroll 的 scroll-behavior: smooth。
// 这个类等页面加载完（load 事件）以后才加上，不直接写在 html 上（2026-12-21 改）：
// 后退、刷新时浏览器会把页面还原到原来滚到的位置，要是这时已经开着平滑滚动，Chrome 有时会把“还原”也做成平滑滚动，
// 新页面先从最上面出现，再一路滑到原来的位置。加载完时浏览器已经还原好了，这时再打开就不会影响它
function enableSmoothScroll() {
  const turnOn = () => document.documentElement.classList.add('smooth-scroll');
  // readyState 是 complete 表示已经加载完；还没有，就等 load 事件（once: true：触发一次以后自动取消监听）。
  // setTimeout(…, 0) 把它排到当前这一轮事件处理之后，浏览器在 load 时要做的事（包括还原位置）先做完
  if (document.readyState === 'complete') setTimeout(turnOn, 0);
  else window.addEventListener('load', () => setTimeout(turnOn, 0), { once: true });
}

// ---------- 启动 ----------
// 2026-12-22 以前这里还有两步：用写在主页里的论文数据生成论文卡片，以及打开 /#projects 这种带 # 的链接时，
// 卡片插进来以后再滚一次（卡片插在那一节上面，会把它往下推）。现在论文卡片由 src/pages/index.astro 在生成网站时写好，
// 浏览器拿到的页面已经是完整的，它自己滚到 # 指的那一节就是对的，这两步都删了
setupTheme(); // 先做：后面哪一步出错，深浅色按钮也已经能用
setupJumps(); // 页内跳转：要在顶栏、目录高亮之前，它们都要用这里定下的 landing（新打开带 # 的网址）
setupTopbar(); // 要在目录高亮之前：菜单里复制出来的链接也要参与高亮
setupBackToTop();
setupHomeLinks();
setupScrollspy();
autoplayThumbs();
enableSmoothScroll();
