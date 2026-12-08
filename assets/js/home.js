/* Homepage behaviour: scroll story, world map, lazy ontology network. */
(function () {
  const script = document.currentScript;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* --- Scroll story ---
     Each chapter's scene ships in its finished state: the svg carries a class for every
     step (k0 k1 ...). On wide screens without reduced motion the chapter pins and the
     classes are swapped for the steps reached so far, driven by the spacers in
     .chapter-steps crossing the middle of the viewport. Everything else stays stacked. */
  function initStory(story) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const wide = window.matchMedia('(min-width: 800px) and (min-height: 600px)');
    const chapters = [...story.querySelectorAll('.chapter')].map((el) => ({
      el,
      last: el.querySelectorAll('.chapter-steps > div').length - 1,
      svgs: [...el.querySelectorAll('svg[data-k]')],
    }));

    function setK(chapter, k) {
      if (chapter.k === k) return;
      chapter.k = k;
      const reached = Array.from({ length: k + 1 }, (_, i) => `k${i}`).join(' ');
      chapter.svgs.forEach((svg) => svg.setAttribute('class', `${svg.dataset.base} ${reached}`));
    }

    /* Chapters above the viewport are finished, chapters below haven't started. */
    function settle() {
      chapters.forEach((chapter) => {
        const box = chapter.el.getBoundingClientRect();
        if (box.bottom < window.innerHeight / 2) setK(chapter, chapter.last);
        else if (box.top > window.innerHeight / 2) setK(chapter, 0);
      });
    }

    const observer = new IntersectionObserver((entries) => {
      if (!wide.matches) return;
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const chapter = chapters.find((c) => c.el.contains(entry.target));
        if (chapter) setK(chapter, Number(entry.target.dataset.k));
      });
    }, { rootMargin: '-50% 0px -50% 0px' });
    chapters.forEach((chapter) => {
      chapter.el.querySelectorAll('.chapter-steps > div').forEach((el) => observer.observe(el));
    });

    function applyMode() {
      story.classList.toggle('story-live', wide.matches);
      if (wide.matches) settle();
      else chapters.forEach((chapter) => setK(chapter, chapter.last));
    }

    wide.addEventListener('change', applyMode);
    applyMode();
  }

  /* --- World map --- */
  const ROLES = {
    lived: 'Lived there',
    field: 'Field work',
    technical: 'Technical work',
    leadership: 'Leadership',
    ancestry: "Family's from here",
  };

  function describe(place) {
    return place.roles.map((r) => ROLES[r]).join(', ');
  }

  async function initMap() {
    const host = document.getElementById('world-map');
    if (!host) return;
    const section = host.closest('.home-map');
    const card = section.querySelector('.map-card');
    const filters = section.querySelector('.map-filters');

    let data;
    try {
      data = await (await fetch(script.dataset.map)).json();
    } catch (err) {
      console.warn('World map not loaded:', err);
      section.hidden = true;
      return;
    }

    const places = data.places;
    const total = Object.keys(places).length;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${data.width} ${data.height}`);
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', `World map highlighting ${total} countries`);
    host.appendChild(svg);
    host.scrollLeft = (host.scrollWidth - host.clientWidth) / 2;

    const shapes = {};
    /* Stripes for the countries my family is from, drawn over their own colour. */
    svg.innerHTML = '<defs><pattern id="map-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
      + '<line class="map-hatch-line" x1="0" y1="0" x2="0" y2="5"/></pattern></defs>';

    data.countries.forEach(({ iso, d }) => {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', 'map-land');
      svg.appendChild(path);
      if (places[iso]) shapes[iso] = [path];
    });

    /* Shapes go last so hover outlines aren't covered, and tiny countries get a marker. */
    Object.entries(shapes).forEach(([iso, [path]]) => {
      svg.appendChild(path);
      const place = places[iso];
      const role = place.roles.find((r) => r !== 'ancestry');
      path.setAttribute('class', `map-place role-${role}`);
      path.setAttribute('tabindex', '0');
      path.setAttribute('aria-label', `${place.name}: ${describe(place)}`);
      const box = path.getBBox();
      if (box.width < 12) {
        const marker = document.createElementNS(SVG_NS, 'circle');
        marker.setAttribute('cx', box.x + box.width / 2);
        marker.setAttribute('cy', box.y + box.height / 2);
        marker.setAttribute('r', 7);
        marker.setAttribute('class', `map-place map-marker role-${role}`);
        svg.appendChild(marker);
        shapes[iso].push(marker);
      }
      if (place.roles.includes('ancestry')) {
        const stripes = document.createElementNS(SVG_NS, 'path');
        stripes.setAttribute('d', path.getAttribute('d'));
        stripes.setAttribute('class', 'map-ancestry');
        stripes.setAttribute('aria-hidden', 'true');
        svg.appendChild(stripes);
        shapes[iso].push(stripes);
      }
    });

    function idleCard() {
      card.innerHTML = '';
      const strong = document.createElement('strong');
      strong.textContent = `${total} countries`;
      const line = document.createElement('span');
      line.textContent = 'Hover or tap one for the detail';
      card.append(strong, line);
    }

    function showCard(place) {
      card.innerHTML = '';
      const strong = document.createElement('strong');
      strong.textContent = place.name;
      const line = document.createElement('span');
      line.textContent = describe(place);
      card.append(strong, line);
      if (place.programmes) {
        const extra = document.createElement('span');
        extra.textContent = `${place.programmes} ACDI/VOCA project${place.programmes > 1 ? 's' : ''}`;
        card.appendChild(extra);
      }
    }

    Object.entries(shapes).forEach(([iso, nodes]) => {
      nodes.forEach((node) => {
        const show = () => showCard(places[iso]);
        node.addEventListener('mouseenter', show);
        node.addEventListener('focus', show);
        node.addEventListener('click', show);
        node.addEventListener('mouseleave', idleCard);
      });
    });
    idleCard();

    function setFilter(role, active) {
      filters.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b === active));
      Object.entries(shapes).forEach(([iso, nodes]) => {
        const match = role === 'all' || places[iso].roles.includes(role);
        nodes.forEach((node) => node.classList.toggle('is-dimmed', !match));
      });
    }

    [['all', 'All'], ...Object.entries(ROLES)].forEach(([role, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `map-filter role-${role}`;
      const count = role === 'all' ? total : Object.values(places).filter((p) => p.roles.includes(role)).length;
      button.textContent = `${label} (${count})`;
      button.setAttribute('aria-pressed', role === 'all');
      button.addEventListener('click', () => setFilter(role, button));
      filters.appendChild(button);
    });

    const body = section.querySelector('.map-table tbody');
    if (!body) return;
    Object.values(places)
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((place) => {
        const row = body.insertRow();
        row.insertCell().textContent = place.name;
        row.insertCell().textContent = describe(place);
        row.insertCell().textContent = place.programmes || '';
      });
  }

  /* --- Ontology network, loaded when it nears the viewport --- */
  function drawNetwork(container, data) {
    const nodes = new vis.DataSet(data.nodes);
    const edges = new vis.DataSet(data.edges);
    const coarse = window.matchMedia('(pointer: coarse)').matches;

    const options = {
      nodes: {
        borderWidth: 1,
        borderWidthSelected: 3,
        font: { face: 'system-ui, -apple-system, sans-serif' },
      },
      edges: {
        smooth: { type: 'continuous' },
        color: { inherit: 'both', opacity: 0.4 },
        width: 1,
      },
      physics: {
        enabled: true,
        solver: 'repulsion',
        repulsion: { nodeDistance: 160, centralGravity: 0.15, springLength: 140, springConstant: 0.04 },
        stabilization: { iterations: 200, updateInterval: 25 },
      },
      /* zoom and touch drag stay off so wheel and swipe keep scrolling the page */
      interaction: { hover: true, tooltipDelay: 100, zoomView: false, dragView: !coarse, dragNodes: !coarse },
      layout: { improvedLayout: true },
    };

    const network = new vis.Network(container, { nodes, edges }, options);
    if (coarse) container.querySelector('canvas').style.touchAction = 'pan-y';

    network.on('click', (params) => {
      if (params.nodes.length > 0) {
        const nodeId = params.nodes[0];
        const connected = network.getConnectedNodes(nodeId);
        nodes.get().forEach((n) => {
          nodes.update({ id: n.id, opacity: n.id === nodeId || connected.includes(n.id) ? 1.0 : 0.15 });
        });
      } else {
        nodes.get().forEach((n) => nodes.update({ id: n.id, opacity: 1.0 }));
      }
    });
  }

  function initNetwork() {
    const container = document.getElementById('ontology-network');
    if (!container) return;

    const load = () => {
      const lib = document.createElement('script');
      lib.src = container.dataset.lib;
      lib.onload = () => {
        fetch(container.dataset.src)
          .then((r) => r.json())
          .then((data) => drawNetwork(container, data))
          .catch((err) => {
            console.warn('Ontology data not loaded:', err);
            container.style.display = 'none';
          });
      };
      document.head.appendChild(lib);
    };

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        load();
      }
    }, { rootMargin: '400px 0px' });
    observer.observe(container);
  }

  const story = document.querySelector('.story');
  if (story) {
    try {
      initStory(story);
    } catch (err) {
      console.warn('Story not started:', err);
      story.classList.remove('story-live');
    }
  }
  initMap();
  initNetwork();
})();
