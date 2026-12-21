/* ============================================================
 * 自动评教 · 控制台脚本
 * 用法：打开"待我评教"列表页 → F12 → Console → 粘贴本脚本 → 回车
 * 逻辑：点击"立即评教" → 勾选所有"很好" → 提交 → 关闭弹窗 → 下一门
 * 停止：随时刷新页面，或在 Console 输入 window.__stopAutoEval = true
 * ============================================================ */
(async function autoEval() {
  window.__stopAutoEval = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  // 当前文档 + 所有同源 iframe（弹窗很可能是 layer/iframe）
  function allRoots() {
    const roots = [document];
    document.querySelectorAll('iframe').forEach((f) => {
      try { if (f.contentDocument) roots.push(f.contentDocument); } catch (e) {}
    });
    return roots;
  }

  // 找文本精确匹配、且层级最深（避免匹配到整个容器）的可见元素
  function findByText(text, roots = allRoots()) {
    const hits = [];
    for (const doc of roots) {
      doc.querySelectorAll('a,button,span,label,div,li,input,p').forEach((el) => {
        if (!visible(el)) return;
        const t = (el.value || el.textContent || '').trim();
        if (t === text) hits.push(el);
      });
    }
    return hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
  }

  // 等待某个条件的元素出现，最多 timeout 毫秒
  async function waitFor(text, timeout = 15000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const els = findByText(text);
      if (els.length) return els;
      await sleep(500);
    }
    return [];
  }

  // 处理各种可跳过的弹窗：
  //   "推荐我最喜欢教师" → 暂不推荐
  //   "助教教师还未评教，立即去评教吗？" → 暂时不评
  const SKIP_BUTTONS = ['暂不推荐', '暂时不评'];
  async function dismissRecommend() {
    for (let i = 0; i < 5; i++) {
      let clicked = false;
      for (const t of SKIP_BUTTONS) {
        const els = findByText(t);
        if (els.length) {
          console.log(`[弹窗] 点击"${t}"跳过`);
          els[0].click();
          clicked = true;
          await sleep(800);
        }
      }
      if (!clicked) return;
    }
  }

  // 自动点掉各种"确定/确认"提示（原生 confirm 直接放行）
  window.confirm = () => true;
  window.alert = (m) => console.log('[alert]', m);
  async function dismissDialogs() {
    for (const t of ['确定', '确认', 'OK']) {
      findByText(t).forEach((el) => { try { el.click(); } catch (e) {} });
      await sleep(200);
    }
  }

  // 勾选当前问卷里全部"很好"
  async function checkAllGood() {
    let count = 0;
    for (const doc of allRoots()) {
      // 情况 A：原生 radio —— 找"很好"文本对应的 input
      doc.querySelectorAll('label, span, div').forEach((el) => {
        if ((el.textContent || '').trim() !== '很好') return;
        if (!visible(el)) return;
        // 先找同 label 内的 radio，再往前找紧邻的 radio
        let radio = el.closest('label')?.querySelector('input[type=radio]')
          || el.previousElementSibling?.querySelector?.('input[type=radio]')
          || el.previousElementSibling;
        if (radio && radio.type === 'radio') {
          if (!radio.checked) radio.click();
          count++;
        } else {
          // 情况 B：自定义单选组件，直接点文本/其父级
          el.click();
          count++;
        }
      });
      // 情况 C：已经渲染好但上面没匹配到 —— 按 radio 组逐个确认
      // （跳过，交给 B 的点击结果）
    }
    console.log(`[勾选] 已点击 ${count} 个"很好"`);
    return count;
  }

  // 找文本以 prefix 开头的可见元素（用于匹配"助教评教 (4)"这类带计数的标签）
  function findByPrefix(prefix) {
    const hits = [];
    for (const doc of allRoots()) {
      doc.querySelectorAll('a,span,li,div,button').forEach((el) => {
        if (!visible(el)) return;
        const t = el.textContent.trim();
        if (t.startsWith(prefix) && t.length < prefix.length + 10) hits.push(el);
      });
    }
    return hits.filter((el) => !hits.some((o) => o !== el && el.contains(o)));
  }

  // ---------- 单个标签页的评教循环 ----------
  async function runQueue(label) {
    console.log(`\n########## 开始：${label} ##########`);
    let round = 0;
    while (!window.__stopAutoEval) {
      round++;
      await dismissRecommend();  // 每轮开头兜底，防止弹窗挡住列表
      const btns = findByText('立即评教');
      if (!btns.length) {
        console.log(`[完成] ${label}：已无"立即评教"。`);
        return true;
      }
      console.log(`\n===== ${label} 第 ${round} 轮，剩余 ${btns.length} 门 =====`);
      btns[0].click();
      await sleep(800);
      await dismissRecommend();  // 有的系统在进入问卷前就弹推荐

      // 等问卷表单出现（以"很好"选项为标志）
      const goods = await waitFor('很好', 15000);
      if (!goods.length) {
        console.warn(`[中止] ${label}：没等到问卷表单，可能弹窗结构不同，请手动看一下。`);
        return false;
      }
      await sleep(500);
      await checkAllGood();
      await sleep(300);

      // 提交
      const submits = findByText('提交');
      if (!submits.length) {
        console.warn(`[中止] ${label}：找不到"提交"按钮。`);
        return false;
      }
      submits[0].click();
      await sleep(1000);
      await dismissRecommend();  // 提交后弹"推荐我最喜欢教师"
      await dismissDialogs();   // 提交成功提示 / 二次确认
      await sleep(1500);
      await dismissRecommend();  // 再兜底检查一次
      await dismissDialogs();   // 关闭问卷弹窗（有些系统关闭也算"确定"）

      // 若弹窗还开着（还能看到"很好"），尝试找关闭按钮
      if (findByText('很好').length) {
        for (const doc of allRoots()) {
          const closer = doc.querySelector('.layui-layer-close, .close, [class*=close]');
          if (closer && visible(closer)) { closer.click(); break; }
        }
        await sleep(800);
      }
      await sleep(1000);
    }
    return false;
  }

  // ---------- 主流程：期末评教 → 切"助教评教"标签 → 再来一遍 ----------
  await runQueue('期末评教');

  if (!window.__stopAutoEval) {
    const tab = findByPrefix('助教评教')[0];
    if (tab) {
      console.log('\n[切换] 点击"助教评教"标签…');
      tab.click();
      await sleep(2000);
      await runQueue('助教评教');
    } else {
      console.warn('[提示] 没找到"助教评教"标签，请手动点击后再重新运行脚本。');
    }
  }
  console.log('[结束] 自动评教脚本已停止。');
})();
