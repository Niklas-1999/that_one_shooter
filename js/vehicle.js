// The Road Rage vehicle: an armored apocalypse pickup with a spiked plow,
// bull bar, roof turret, spinning wheels, headlights and nitro flames.
// Physics live in modes/drive.js; this class only builds and poses the model.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const rb = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, r);

export class Vehicle {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();     // position + yaw
    this.body = new THREE.Group();     // suspension pitch / roll
    this.root.add(this.body);
    const paint = new THREE.MeshStandardMaterial({ color: 0xd8642a, roughness: 0.45, metalness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6, metalness: 0.5 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35, metalness: 0.85 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x14202c, roughness: 0.1, metalness: 0.6 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.85 });
    const rust = new THREE.MeshStandardMaterial({ color: 0x8a4a2a, roughness: 0.8, metalness: 0.3 });
    this.mats = [paint, dark, steel, glass, rubber, rust];
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = this.body) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    // chassis + body
    add(rb(2.1, 0.5, 4.3, 0.12), dark, 0, 0.55, 0);
    add(rb(2.15, 0.62, 4.2, 0.22), paint, 0, 0.98, 0.05);
    add(rb(1.95, 0.78, 1.9, 0.25), paint, 0, 1.62, 0.25);
    add(rb(1.97, 0.5, 1.7, 0.18), glass, 0, 1.7, 0.2);
    add(rb(2.0, 0.08, 1.4, 0.03), rust, 0, 1.3, -1.25);                       // hood plate
    for (const s of [-1, 1]) {
      add(rb(0.08, 0.55, 1.4, 0.03), steel, s * 1.09, 1.05, 0.2);            // door armor
      for (let i = 0; i < 3; i++) add(new THREE.SphereGeometry(0.04, 6, 4), steel, s * 1.14, 1.15, -0.25 + i * 0.45);
      add(rb(0.12, 0.42, 1.9, 0.04), dark, s * 1.0, 1.38, 1.55);              // bed walls
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), steel, s * 0.75, 0.55, 2.2, Math.PI / 2); // exhaust
    }
    add(rb(2.0, 0.42, 0.12, 0.04), dark, 0, 1.38, 2.47);
    // roll cage + roof turret
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.05, 0.05, 2.0, 8), steel, s * 0.85, 2.05, 1.0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 8), steel, 0, 2.05, 2.0, 0, 0, Math.PI / 2);
    this.turret = new THREE.Group();
    this.turret.position.set(0, 2.05, 0.35);
    this.body.add(this.turret);
    add(new THREE.CylinderGeometry(0.38, 0.45, 0.25, 16), dark, 0, 0, 0, 0, 0, 0, this.turret);
    add(rb(0.5, 0.36, 0.7, 0.1), dark, 0, 0.25, -0.05, 0, 0, 0, this.turret);
    add(rb(0.62, 0.5, 0.08, 0.03), steel, 0, 0.28, -0.42, 0, 0, 0, this.turret);
    this.barrels = [];
    for (const s of [-1, 1]) this.barrels.push(add(new THREE.CylinderGeometry(0.055, 0.055, 1.0, 10), steel, s * 0.11, 0.26, -0.85, Math.PI / 2, 0, 0, this.turret));
    // plow with spikes + bull bar
    add(rb(2.6, 0.95, 0.22, 0.06), steel, 0, 0.62, -2.45, 0.38);
    for (let i = 0; i < 6; i++) add(new THREE.ConeGeometry(0.09, 0.42, 8), steel, -1.1 + i * 0.44, 0.7, -2.72, -Math.PI / 2 + 0.38);
    for (const y of [0.95, 1.2]) add(new THREE.CylinderGeometry(0.06, 0.06, 2.0, 8), dark, 0, y, -2.2, 0, 0, Math.PI / 2);
    // headlights
    this.lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.8, 2.2), toneMapped: false });
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 14), this.lightMat, s * 0.7, 1.08, -2.12, Math.PI / 2);
    for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.1, 10, 8), this.lightMat, s * 0.35, 2.12, -0.5);
    // wheels
    this.wheels = [];
    const tire = new THREE.CylinderGeometry(0.5, 0.5, 0.42, 20); tire.rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(0.26, 0.26, 0.44, 12); hub.rotateZ(Math.PI / 2);
    for (const sx of [-1, 1]) for (const sz of [-1.4, 1.4]) {
      const w = new THREE.Group();
      w.position.set(sx * 1.08, 0.5, sz);
      add(tire, rubber, 0, 0, 0, 0, 0, 0, w);
      add(hub, steel, 0, 0, 0, 0, 0, 0, w);
      for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.46, 0.06, 0.12), dark, 0, 0, 0, i * Math.PI / 4, 0, 0, w);
      this.root.add(w);
      this.wheels.push(w);
    }
    // nitro flames
    this.flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.4, 4), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.flames = [];
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.2, 10, 1, true), this.flameMat);
      f.rotation.x = -Math.PI / 2; f.position.set(s * 0.75, 0.55, 3.05);
      this.body.add(f); this.flames.push(f);
    }
    // a real headlight for night levels
    this.spot = new THREE.SpotLight(0xfff0d8, 0, 45, 0.6, 0.6, 1.4);
    this.spot.position.set(0, 1.4, -2);
    this.spot.target.position.set(0, 0, -20);
    this.root.add(this.spot, this.spot.target);
    this.root.visible = false;
    scene.add(this.root);
    this.spin = 0;
  }

  setNight(n) { this.spot.intensity = n > 0.4 ? 60 : 0; }

  pose(x, y, z, yaw, pitch, roll, speed, boost, dt, time) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.body.rotation.set(pitch, 0, roll);
    this.body.position.y = Math.sin(time * 18) * 0.015 * Math.min(1, speed / 10);
    this.spin -= speed * dt / 0.5;
    for (const w of this.wheels) w.rotation.x = this.spin;
    for (const f of this.flames) {
      f.visible = boost > 0.01;
      f.scale.set(1, (0.7 + Math.random() * 0.6) * boost, 1);
      f.position.z = 3.05 + 0.6 * boost;
    }
  }

  recoil(k) { for (const b of this.barrels) b.position.z = -0.85 + k * 0.12; }

  dispose() { this.scene.remove(this.root); for (const m of this.mats) m.dispose(); }
}
