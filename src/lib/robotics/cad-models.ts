"use client";

import { useEffect, useState } from "react";

/**
 * Modelos CAD reais (.glb) importados pelo usuário — um por tipo de componente.
 * Ficam no IndexedDB do navegador (não vão para o servidor) e substituem o modelo procedural na
 * vista 3D, escalados automaticamente para o tamanho da peça. Só aceitamos glTF binário (.glb),
 * autocontido: arquivos .gltf com texturas externas não carregariam de um blob.
 */

const DB = "aetheron-cad";
const STORE = "models";
const MAX_BYTES = 25 * 1024 * 1024;
const listeners = new Set<() => void>();
const urls = new Map<string, string>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB indisponível"));
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = run(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Falha no IndexedDB"));
  });
}

const notify = () => listeners.forEach((l) => l());

/** Validates and stores a .glb for a component type. Throws with a user-facing message. */
export async function saveCadModel(defId: string, file: File): Promise<void> {
  if (file.size > MAX_BYTES) throw new Error("Modelo acima de 25 MB. Simplifique a malha ou comprima com Draco/meshopt.");
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const magic = String.fromCharCode(...head.slice(0, 4));
  const version = head[4] | (head[5] << 8);
  if (magic !== "glTF" || version !== 2) throw new Error("Arquivo inválido: envie um glTF 2.0 binário (.glb). Converta STEP/STL no Blender ou no CAD Assistant.");
  await tx("readwrite", (s) => s.put(file, defId));
  const old = urls.get(defId);
  if (old) URL.revokeObjectURL(old);
  urls.delete(defId);
  notify();
}

export async function removeCadModel(defId: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(defId));
  const old = urls.get(defId);
  if (old) URL.revokeObjectURL(old);
  urls.delete(defId);
  notify();
}

async function urlFor(defId: string): Promise<string | null> {
  const cached = urls.get(defId);
  if (cached) return cached;
  const blob = await tx<Blob | undefined>("readonly", (s) => s.get(defId) as IDBRequest<Blob | undefined>);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(defId, url);
  return url;
}

/** Object URL of the imported model for a component type, or null (procedural model). */
export function useCadModelUrl(defId: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      urlFor(defId)
        .then((u) => alive && setUrl(u))
        .catch(() => alive && setUrl(null));
    void load();
    listeners.add(load);
    return () => {
      alive = false;
      listeners.delete(load);
    };
  }, [defId]);
  return url;
}
