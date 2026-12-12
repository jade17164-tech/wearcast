const demo = document.querySelector('.demo');
const selector = demo.querySelector('.switch');
const product = document.getElementById('product');
const garments = {
  stripe: ['breton', '스트라이프 티셔츠'],
  oxford: ['shirt', '옥스퍼드 셔츠'],
  polo: ['polo', '그린 폴로']
};
selector.hidden = false;
selector.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.value === demo.dataset.look) return;
  demo.dataset.look = button.value;
  for (const choice of selector.querySelectorAll('button')) {
    choice.setAttribute('aria-pressed', String(choice === button));
  }
  for (const photo of demo.querySelectorAll('[data-pose]')) {
    const active = photo.dataset.pose === button.value;
    photo.classList.toggle('active', active);
    photo.setAttribute('aria-hidden', String(!active));
  }
  const [file, name] = garments[button.value];
  product.src = '/landing-assets/' + file + '.webp';
  product.alt = name + ' 상품컷';
});

if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('reveal');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.15 });
  document.querySelectorAll('.gallery figure, .closing').forEach(section => observer.observe(section));
}
