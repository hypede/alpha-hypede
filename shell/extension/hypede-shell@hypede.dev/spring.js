// Пружинные анимации, как в iOS: движение с инерцией и мягким перелётом.
// Готовые кривые Clutter так не умеют, поэтому значения на каждом кадре
// считаются из уравнения затухающей пружины.

import Clutter from 'gi://Clutter';
import St from 'gi://St';

// Положение пружины от 0 до 1 в момент t ∈ [0, 1]; bounce — сила перелёта.
export function springAt(t, bounce = 0.3) {
    if (t >= 1)
        return 1;
    const zeta = 1 - bounce, w = 13, wd = w * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + zeta * w / wd * Math.sin(wd * t));
}

// Пружины актора по свойствам: у scale_x и scale_y, у сдвига и масштаба —
// свои. Новая пружина останавливает только те, что двигают те же свойства.
// Раньше пружина на актора была одна, и вторая (например, scale_y сразу
// после scale_x) обрывала первую: окно так и оставалось сжатым по ширине.
function running(actor) {
    return actor._hdSprings ??= new Set();
}

// Остановить пружины актора. Без props — все, и свойства остаются как есть.
// С props — только пересекающиеся с ними; их остальные свойства сразу
// получают конечные значения, чтобы ничего не застряло на полпути.
export function stopSpring(actor, props = null) {
    const springs = actor._hdSprings;
    if (!springs)
        return;
    for (const run of [...springs]) {
        const keys = Object.keys(run.props);
        if (props && !keys.some(k => k in props))
            continue;
        springs.delete(run);
        run.timeline.stop();
        if (props) {
            for (const k of keys) {
                if (!(k in props))
                    actor[k] = run.props[k];
            }
        }
    }
}

// Как actor.ease(props), только пружиной. Учитывает скорость анимаций.
export function spring(actor, props, {duration = 560, bounce = 0.3, onStopped} = {}) {
    stopSpring(actor, props);
    const st = St.Settings.get();
    if (!st.enable_animations || !actor.mapped) {
        Object.assign(actor, props);
        onStopped?.(true);
        return;
    }
    const from = Object.fromEntries(Object.keys(props).map(k => [k, actor[k]]));
    const timeline = new Clutter.Timeline({actor, duration: Math.max(1, Math.round(duration * st.slow_down_factor))});
    const run = {timeline, props};
    running(actor).add(run);
    timeline.connect('new-frame', () => {
        const p = springAt(timeline.get_progress(), bounce);
        for (const k in props)
            actor[k] = from[k] + (props[k] - from[k]) * p;
    });
    timeline.connect('stopped', (_t, finished) => {
        actor._hdSprings?.delete(run);
        if (finished)
            Object.assign(actor, props);
        onStopped?.(finished);
    });
    timeline.start();
}
