/* Homepage behaviour: scroll story, world map, lazy ontology network. */
(function () {
  const script = document.currentScript;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* --- Scroll story ---
     Wide screens pin the panels over one shared scene and step through on scroll.
     Everything else keeps the stacked layout, which needs no script. The scene's
     CSS reads a class for every state reached so far: r0 r1 r2 ... */
  function initStory(story) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const frame = story.querySelector('.story-frame');
    const panels = [...frame.querySelectorAll('.story-panel')];
    const house = frame.querySelector('.story-stage svg');
    const wide = window.matchMedia('(min-width: 800px) and (min-height: 600px)');
    let step = 0;
    let state = 0;

    function setLinks(panel, on) {
      panel.querySelectorAll('a').forEach((a) => { a.tabIndex = on ? 0 : -1; });
    }

    function render() {
      frame.dataset.step = step;
      panels.forEach((panel) => {
        const active = Number(panel.dataset.step) === step;
        panel.classList.toggle('is-active', active);
        setLinks(panel, active);
      });
      const reached = Array.from({ length: state + 1 }, (_, i) => `r${i}`);
      house.setAttribute('class', `reno ${reached.join(' ')}`);
    }

    function applyMode() {
      story.classList.toggle('story-live', wide.matches);
      if (wide.matches) {
        render();
      } else {
        panels.forEach((panel) => setLinks(panel, true));
      }
    }

    const stepObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && wide.matches) {
          step = Number(entry.target.dataset.step);
          state = Number(entry.target.dataset.s);
          render();
        }
      });
    }, { rootMargin: '-50% 0px -50% 0px' });
    story.querySelectorAll('.story-steps > div').forEach((el) => stepObserver.observe(el));

    wide.addEventListener('change', applyMode);
    applyMode();
  }

  /* --- World map --- */
  const ROLES = {
    lived: 'Lived there',
    field: 'Field work',
    technical: 'Technical work',
    leadership: 'Leadership',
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
      path.setAttribute('class', `map-place role-${place.roles[0]}`);
      path.setAttribute('tabindex', '0');
      path.setAttribute('aria-label', `${place.name}: ${describe(place)}`);
      const box = path.getBBox();
      if (box.width < 12) {
        const marker = document.createElementNS(SVG_NS, 'circle');
        marker.setAttribute('cx', box.x + box.width / 2);
        marker.setAttribute('cy', box.y + box.height / 2);
        marker.setAttribute('r', 7);
        marker.setAttribute('class', `map-place map-marker role-${place.roles[0]}`);
        svg.appendChild(marker);
        shapes[iso].push(marker);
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
