/* Lightweight zero-dependency WebGL Signal Sea — matches LMMs-Lab's cyberspace point-cloud ocean. */
(function () {
    var canvas = document.getElementById('cyberspace');
    if (!canvas) return;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    var gl = null;
    try {
        gl = canvas.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'low-power' });
    } catch (e) {}
    if (!gl) {
        canvas.remove();
        return;
    }

    var vsSrc = [
        'attribute vec3 a_pos;',
        'attribute float a_seed;',
        'uniform float u_time;',
        'uniform float u_aspect;',
        'uniform float u_ratio;',
        'varying float v_intensity;',
        'varying float v_fade;',
        'float sea(vec2 p, float t) {',
        '  float swell = pow(0.5 + 0.5 * sin(p.y * 0.075 - t * 0.42 + sin(p.x * 0.035) * 1.4), 3.0);',
        '  return swell * 4.6',
        '    + 0.85 * sin(p.x * 0.11 + p.y * 0.07 + t * 0.5)',
        '    + 0.50 * sin(p.x * -0.23 + p.y * 0.17 + t * 0.73)',
        '    + 0.22 * sin(p.x * 0.47 + p.y * 0.39 - t * 1.05);',
        '}',
        'void main() {',
        '  vec3 p = a_pos;',
        '  float h = sea(p.xz, u_time);',
        '  p.y = h;',
        '  float crest = smoothstep(1.2, 4.6, h);',
        '  v_intensity = 0.92 + a_seed * 0.55 + crest * 1.65;',
        '  float camX = sin(u_time * 0.04) * 2.4;',
        '  float camY = 11.2 + sin(u_time * 0.03) * 0.65;',
        '  float camZ = 32.0 * clamp(1.45 / max(u_aspect, 0.5), 1.0, 2.0);',
        '  vec3 d = p - vec3(camX, camY, camZ);',
        '  vec3 fwd = normalize(vec3(-camX, 3.4 - camY, -44.0 - camZ));',
        '  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));',
        '  vec3 up = cross(right, fwd);',
        '  float vx = dot(d, right);',
        '  float vy = dot(d, up);',
        '  float vz = dot(d, fwd);',
        '  float f = 1.0 / tan(radians(53.0) * 0.5);',
        '  float nearP = 0.1; float farP = 240.0;',
        '  v_fade = smoothstep(4.0, 16.0, vz) * (1.0 - smoothstep(115.0, 180.0, vz));',
        '  gl_PointSize = clamp(1.5 * u_ratio * (82.0 / max(vz, 0.5)), 1.1, 3.8);',
        '  gl_Position = vec4((vx * f) / max(u_aspect, 0.2), vy * f, ((farP + nearP) * vz - 2.0 * farP * nearP) / (farP - nearP), vz);',
        '}'
    ].join('\n');

    var fsSrc = [
        'precision mediump float;',
        'uniform vec3 u_ink;',
        'uniform float u_opacity;',
        'varying float v_intensity;',
        'varying float v_fade;',
        'void main() {',
        '  float r = length(gl_PointCoord - 0.5);',
        '  if (r > 0.5) discard;',
        '  float alpha = clamp(v_intensity * v_fade * u_opacity * (1.0 - r * 0.8), 0.0, 1.0);',
        '  gl_FragColor = vec4(u_ink, alpha);',
        '}'
    ].join('\n');

    function compile(type, src) {
        var s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return null;
        return s;
    }

    var vs = compile(gl.VERTEX_SHADER, vsSrc);
    var fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) { canvas.remove(); return; }
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.remove(); return; }
    gl.useProgram(prog);

    var positions = [];
    var seeds = [];
    var state = 43;
    function rand() {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    }
    for (var x = -88; x < 88; x += 0.62) {
        for (var z = -148; z < 32; z += 0.58) {
            positions.push(x + rand() * 0.26, 0, z);
            seeds.push(rand());
        }
    }
    var count = seeds.length;

    var posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

    var seedBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, seedBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(seeds), gl.STATIC_DRAW);
    var aSeed = gl.getAttribLocation(prog, 'a_seed');
    gl.enableVertexAttribArray(aSeed);
    gl.vertexAttribPointer(aSeed, 1, gl.FLOAT, false, 0, 0);

    var uTime = gl.getUniformLocation(prog, 'u_time');
    var uAspect = gl.getUniformLocation(prog, 'u_aspect');
    var uRatio = gl.getUniformLocation(prog, 'u_ratio');
    var uInk = gl.getUniformLocation(prog, 'u_ink');
    var uOpacity = gl.getUniformLocation(prog, 'u_opacity');

    gl.enable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    var ratio = 1;
    var elapsed = 0;
    var last = 0;
    var raf = 0;

    function applyTheme() {
        var light = document.documentElement.dataset.theme === 'light';
        if (light) {
            gl.uniform3f(uInk, 22 / 255, 126 / 255, 150 / 255);
            gl.uniform1f(uOpacity, 0.56);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        } else {
            gl.uniform3f(uInk, 40 / 255, 147 / 255, 165 / 255);
            gl.uniform1f(uOpacity, 0.78);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        }
        draw();
    }

    function resize() {
        ratio = Math.min(window.devicePixelRatio || 1, 1.25);
        var w = Math.max(1, Math.floor(window.innerWidth * ratio));
        var h = Math.max(1, Math.floor(window.innerHeight * ratio));
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
        gl.uniform1f(uAspect, window.innerWidth / Math.max(1, window.innerHeight));
        gl.uniform1f(uRatio, ratio);
        draw();
    }

    function draw() {
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(uTime, elapsed);
        gl.drawArrays(gl.POINTS, 0, count);
    }

    function tick(now) {
        raf = 0;
        if (document.hidden || (reduced && reduced.matches)) return;
        if (now - last >= 33) {
            elapsed += Math.min((now - last) / 1000, 0.06);
            last = now;
            draw();
        }
        raf = requestAnimationFrame(tick);
    }

    function start() {
        cancelAnimationFrame(raf);
        last = performance.now();
        if (!document.hidden && !(reduced && reduced.matches)) {
            raf = requestAnimationFrame(tick);
        } else {
            draw();
        }
    }

    new MutationObserver(applyTheme).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme']
    });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', start);
    if (reduced && reduced.addEventListener) reduced.addEventListener('change', start);
    canvas.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        cancelAnimationFrame(raf);
        canvas.style.display = 'none';
    });

    resize();
    applyTheme();
    start();
})();
