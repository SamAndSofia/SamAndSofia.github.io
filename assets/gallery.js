const works = [...document.querySelectorAll('.work')];
const filters = [...document.querySelectorAll('[data-show]')];
for (const button of filters) {
  button.addEventListener('click', () => {
    const mode = button.dataset.show;
    for (const item of filters) item.setAttribute('aria-pressed', String(item === button));
    for (const work of works) work.hidden = mode !== 'all' && mode !== work.dataset.format;
    document.querySelector('#count').textContent = '正在展示 ' + works.filter(w => !w.hidden).length + ' 件作品';
  });
}
const about = document.querySelector('#about');
document.querySelector('#about-open').addEventListener('click', () => about.showModal());
about.addEventListener('click', e => {
  if (e.target !== about) return;
  const box = about.getBoundingClientRect();
  if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) about.close();
});
const lucky = document.querySelector('#lucky');
const games = works.filter(w => w.dataset.format === 'web');
function shuffle() {
  const choices = games.filter(game => game.href !== lucky.href);
  lucky.href = choices[Math.floor(Math.random() * choices.length)].href;
}
shuffle();
lucky.addEventListener('click', () => setTimeout(shuffle, 0));
document.documentElement.classList.add('enhanced');
