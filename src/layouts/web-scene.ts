function mountFigures() {
  document.querySelectorAll<HTMLElement>('web-scene').forEach(host => {
    if (host.querySelector('figure')) return;
    const scene = host.dataset.scene;
    const template = [...document.querySelectorAll<HTMLTemplateElement>('template[data-web-figure]')]
      .find(item => item.dataset.webFigure === scene);
    if (!(template instanceof HTMLTemplateElement)) return;
    const fragment = template.content.cloneNode(true) as DocumentFragment;
    const figure = fragment.querySelector('figure')!;
    const steps = [...figure.querySelectorAll<HTMLButtonElement>('[data-nodes]')];
    const prev = figure.querySelector<HTMLButtonElement>('[data-prev]')!;
    const next = figure.querySelector<HTMLButtonElement>('[data-next]')!;
    let current = 0;
    function show(index: number) {
      current = index;
      const step = steps[index].dataset;
      steps.forEach((button,i) => button.setAttribute('aria-pressed',String(i===index)));
      for (const key of ['node','edge']) {
        figure.querySelectorAll('[data-'+key+']').forEach(item => {
          item.classList.toggle('dim', !step[key+'s']!.includes(item.getAttribute('data-'+key)!));
        });
      }
      figure.querySelector('figcaption')!.textContent = step.caption!;
      figure.querySelector('[data-position]')!.textContent = (index+1)+' / '+steps.length;
      prev.disabled = index===0;
      next.textContent = index===steps.length-1 ? 'Restart ↺' : 'Next →';
    }
    steps.forEach((button,i) => button.onclick=()=>show(i));
    prev.onclick=()=>show(Math.max(0,current-1));
    next.onclick=()=>show((current+1)%steps.length);
    show(0);
    host.replaceChildren(fragment);
  });
}
document.addEventListener('astro:page-load', mountFigures);
mountFigures();
