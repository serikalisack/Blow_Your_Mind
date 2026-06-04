/**
 * 3D Engine Core - Interactive Particle System
 */

const canvas = document.getElementById('visualizer');
const ctx = canvas.getContext('2d');

// Engine Settings Object mapped to DOM Controls
const config = {
    pattern: 'tunnel',
    colorScheme: 'cyberpunk',
    rings: 45,
    speed: 1.0,
    amplitude: 1.2,
    particleSize: 2.0,
    particlesPerRing: 60 // Keeps rendering loop consistent
};

// Camera Angle state variables
let camera = {
    rotX: 0.4,
    rotY: -0.6,
    rotZ: 0,
    zoom: 1.0,
    targetZoom: 1.0,
    isDragging: false,
    prevMouseX: 0,
    prevMouseY: 0
};

let isPreview = false;

// Timeline counter tracking runtime offsets
let time = 0;

/**
 * Initialize Event Listeners for DOM Controls
 */
function initControls() {
    const inputs = [
        { id: 'rings', key: 'rings', valId: 'val-rings' },
        { id: 'speed', key: 'speed', valId: 'val-speed', isFloat: true },
        { id: 'amplitude', key: 'amplitude', valId: 'val-amplitude', isFloat: true },
        { id: 'pSize', key: 'particleSize', valId: 'val-size', isFloat: true }
    ];

    inputs.forEach(input => {
        const el = document.getElementById(input.id);
        const valEl = document.getElementById(input.valId);
        el.addEventListener('input', (e) => {
            const v = input.isFloat ? parseFloat(e.target.value) : parseInt(e.target.value);
            config[input.key] = v;
            valEl.textContent = v.toFixed(input.isFloat ? 1 : 0);
        });
    });

    document.getElementById('morphPattern').addEventListener('change', (e) => {
        config.pattern = e.target.value;
    });

    document.getElementById('colorScheme').addEventListener('change', (e) => {
        config.colorScheme = e.target.value;
    });

    // 3D Orbit Interaction events
    window.addEventListener('mousedown', (e) => {
        if(e.target.closest('.control-panel')) return; // Avoid drag when adjusting UI
        camera.isDragging = true;
        camera.prevMouseX = e.clientX;
        camera.prevMouseY = e.clientY;
    });

    window.addEventListener('mousemove', (e) => {
        if (!camera.isDragging) return;
        const deltaX = e.clientX - camera.prevMouseX;
        const deltaY = e.clientY - camera.prevMouseY;

        camera.rotY += deltaX * 0.007;
        camera.rotX += deltaY * 0.007;

        camera.prevMouseX = e.clientX;
        camera.prevMouseY = e.clientY;
    });

    window.addEventListener('mouseup', () => camera.isDragging = false);

    // Touch support for mobile dragging
    window.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        if (t.target && t.target.closest && t.target.closest('.control-panel')) return;
        camera.isDragging = true;
        camera.prevMouseX = t.clientX;
        camera.prevMouseY = t.clientY;
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
        if (!camera.isDragging) return;
        const t = e.touches[0];
        const deltaX = t.clientX - camera.prevMouseX;
        const deltaY = t.clientY - camera.prevMouseY;
        camera.rotY += deltaX * 0.007;
        camera.rotX += deltaY * 0.007;
        camera.prevMouseX = t.clientX;
        camera.prevMouseY = t.clientY;
    }, { passive: true });

    window.addEventListener('touchend', () => camera.isDragging = false);
    
    window.addEventListener('wheel', (e) => {
        if(e.target.closest('.control-panel')) return;
        camera.targetZoom -= e.deltaY * 0.001;
        camera.targetZoom = Math.max(0.3, Math.min(camera.targetZoom, 2.5));
    }, { passive: true });
}

/**
 * Handle Resizing of window view without distortion
 */
function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeCanvas);

/**
 * Vector transformation application utilizing rotation matrices
 */
function transform3D(x, y, z, cosX, sinX, cosY, sinY) {
    // Pitch calculation (X rotation)
    let y1 = y * cosX - z * sinX;
    let z1 = y * sinX + z * cosX;

    // Yaw calculation (Y rotation)
    let x2 = x * cosY + z1 * sinY;
    let z2 = -x * sinY + z1 * cosY;

    return { x: x2, y: y1, z: z2 };
}

/**
 * Evaluates dynamic color gradients matching user selection
 */
function getParticleColor(index, maxRings, theta, colorProgress) {
    const h = (colorProgress + (index / maxRings) * 360) % 360;
    
    switch (config.colorScheme) {
        case 'matrix':
            return `rgba(0, 255, 70, ${0.3 + (1 - index / maxRings) * 0.7})`;
        case 'solar':
            return `hsla(${20 + (index / maxRings) * 35}, 100%, 55%, 0.85)`;
        case 'rainbow':
            return `hsla(${h}, 90%, 60%, 0.85)`;
        case 'cyberpunk':
        default:
            // Gradient mix shifting from Magenta to Deep Royal Purple
            const mixFactor = index / maxRings;
            if (mixFactor < 0.5) {
                return `rgba(230, 0, 255, ${0.9 - mixFactor})`;
            } else {
                return `rgba(0, 140, 255, ${0.4 + mixFactor * 0.5})`;
            }
    }
}

/**
 * Main application animation update loop
 */
function animate() {
    // Clear display for current frame refresh
    ctx.fillStyle = '#050508';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    // Perspective view depth setting mapping
    const focalLength = Math.min(canvas.width, canvas.height) * 0.8;

    // Standardize camera zoom scaling transitions smoothly
    camera.zoom += (camera.targetZoom - camera.zoom) * 0.1;

    // Precalculate trigonometric operations once to conserve compute capacity
    const cosX = Math.cos(camera.rotX);
    const sinX = Math.sin(camera.rotX);
    const cosY = Math.cos(camera.rotY);
    const sinY = Math.sin(camera.rotY);

    time += 0.02 * config.speed;
    const colorProgress = (time * 15) % 360;

    // Storage array for generating sorted point clouds (Depth Sorting/Z-buffering)
    const renderQueue = [];

    const totalRings = config.rings;
    const pPerRing = config.particlesPerRing;

    // Generate coordinate datasets based on selected pattern math
    for (let i = 0; i < totalRings; i++) {
        // Normalize linear progression parameters
        const normI = i / totalRings;
        
        for (let j = 0; j < pPerRing; j++) {
            const theta = (j / pPerRing) * Math.PI * 2;
            
            let x = 0, y = 0, z = 0;
            let baseRadius = 130;

            // Mathematical structure calculation matrices
            if (config.pattern === 'tunnel') {
                // Cylindrical matrix
                const waveOffset = Math.sin(i * 0.25 - time * 2) * 45 * config.amplitude;
                x = baseRadius * Math.cos(theta);
                y = baseRadius * Math.sin(theta) + waveOffset;
                z = (i - totalRings / 2) * 14;

            } else if (config.pattern === 'tornado') {
                // Funnel geometry pinching into central point
                const twist = i * 0.12;
                const taperRadius = baseRadius * (i / totalRings) * 1.8;
                const waveOffset = Math.cos(i * 0.3 - time * 2.5) * 20 * config.amplitude;
                
                x = taperRadius * Math.cos(theta + twist);
                y = taperRadius * Math.sin(theta + twist);
                z = (i - totalRings / 2) * 12 + waveOffset;

            } else if (config.pattern === 'helix') {
                // Dual intertwined helix structures using alternating phase assignments
                const twistPhase = i * 0.2 + time * 1.5;
                const isSecondStrand = j >= pPerRing / 2;
                const strandAngle = isSecondStrand ? twistPhase + Math.PI : twistPhase;
                
                // Track nodes closer to strand focal centers
                const distributionDist = Math.sin(theta * 2); 
                
                x = Math.cos(strandAngle) * 140 + (Math.cos(theta) * 30 * distributionDist);
                y = Math.sin(strandAngle) * 140 + (Math.sin(theta) * 30 * distributionDist);
                z = (i - totalRings / 2) * 15;

            } else if (config.pattern === 'fabric') {
                // Planar matrix processing setup 
                const gridRows = Math.sqrt(totalRings * pPerRing); 
                const row = Math.floor((i * pPerRing + j) / gridRows);
                const col = (i * pPerRing + j) % gridRows;
                
                const normRow = row / gridRows - 0.5;
                const normCol = col / gridRows - 0.5;
                
                x = normRow * 550;
                z = normCol * 550;
                y = Math.sin(normRow * 5 - time) * Math.cos(normCol * 5 - time) * 60 * config.amplitude;
            }

            // Apply camera orientation rotations
            const rotated = transform3D(x, y, z, cosX, sinX, cosY, sinY);
            
            // Adjust depth calculation values by current camera zoom metric
            rotated.z += 650 / camera.zoom;

            // Perspective culling checks to bypass out-of-bounds nodes
            if (rotated.z > 50) {
                renderQueue.push({
                    x: rotated.x,
                    y: rotated.y,
                    z: rotated.z,
                    color: getParticleColor(i, totalRings, theta, colorProgress)
                });
            }
        }
    }

    // Depth Sorting Implementation (Painter's Algorithm)
    // Renders nodes furthest away first so foreground overlaps them correctly.
    renderQueue.sort((nodeA, nodeB) => nodeB.z - nodeA.z);

    // Render sorted point clouds onto the viewport layout
    const pSizeBase = config.particleSize;
    for (let k = 0; k < renderQueue.length; k++) {
        const pt = renderQueue[k];
        
        // Final screen space coordinate mapping via perspective division
        const scale = focalLength / pt.z;
        const screenX = pt.x * scale + cx;
        const screenY = pt.y * scale + cy;

        // Skips rendering items pushed outside visible screen limits
        if (screenX >= 0 && screenX <= canvas.width && screenY >= 0 && screenY <= canvas.height) {
            // Scale rendering particle sizes proportional to distance values
            const calculatedRadius = Math.max(0.2, pSizeBase * scale * 0.8);
            
            ctx.beginPath();
            ctx.arc(screenX, screenY, calculatedRadius, 0, Math.PI * 2);
            ctx.fillStyle = pt.color;
            ctx.fill();
        }
    }

    requestAnimationFrame(animate);
}

// Fire up engine setup operations
resizeCanvas();
initControls();

const controlPanel = document.querySelector('.control-panel');
const controlToggle = document.getElementById('controlToggle');
const previewButton = document.getElementById('previewButton');

function setPreviewState(active) {
    isPreview = active;
    document.body.classList.toggle('preview-active', active);
    if (previewButton) {
        previewButton.textContent = active ? 'Exit Preview' : 'Preview';
        previewButton.classList.toggle('exit', active);
    }
    if (controlToggle) {
        controlToggle.textContent = active ? '✕ Exit Preview' : '☰ Menu';
        controlToggle.setAttribute('aria-label', active ? 'Exit Preview' : 'Open Controls');
        controlToggle.setAttribute('aria-expanded', active ? 'true' : 'false');
    }
    if (active && controlPanel) {
        controlPanel.classList.remove('open');
    }
}

if (previewButton) {
    previewButton.addEventListener('click', (e) => {
        e.stopPropagation();
        setPreviewState(!isPreview);
    });
}

if (controlToggle && controlPanel) {
    controlToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isPreview) {
            setPreviewState(false);
            return;
        }
        const isOpen = controlPanel.classList.toggle('open');
        controlToggle.setAttribute('aria-expanded', isOpen);
    });

    window.addEventListener('click', (e) => {
        if (window.innerWidth <= 768 && controlPanel.classList.contains('open') && !isPreview) {
            if (!e.target.closest('.control-panel') && !e.target.closest('#controlToggle')) {
                controlPanel.classList.remove('open');
                controlToggle.setAttribute('aria-expanded', false);
            }
        }
    });
}

window.addEventListener('resize', () => {
    resizeCanvas();
    if (window.innerWidth > 768 && controlPanel) {
        controlPanel.classList.remove('open');
    }
    if (isPreview) {
        setPreviewState(true);
    }
});

setPreviewState(false);
requestAnimationFrame(animate);