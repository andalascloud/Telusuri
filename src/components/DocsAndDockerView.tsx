import { BookOpen, Database, ExternalLink, GitBranch, Server, Terminal } from 'lucide-react';

interface DocsAndDockerViewProps {
  embedded?: boolean;
}

export function DocsAndDockerView({ embedded = false }: DocsAndDockerViewProps) {
  return (
    <div className={embedded ? 'mt-6 space-y-6' : 'mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-8'}>
      <div className="border-b border-slate-200 pb-5">
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
          Dokumentasi API, PostGIS & Panduan Deployment Docker
        </h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Referensi teknis lengkap untuk menjalankan pipeline <code className="font-mono text-slate-800">indonesia.osm.pbf</code> ke PostGIS, caching Redis, Swagger UI, serta tata kelola Git Flow.
        </p>
      </div>

      {/* Swagger & OpenAPI Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Dokumentasi API Interaktif (Swagger / OpenAPI 3.0)
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Seluruh endpoint vector tiles MVT, pencarian lokasi, ekspor GeoJSON/Shapefile, OAuth2, dan manajemen admin terdokumentasi di Swagger UI.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/api/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[44px] md:min-h-0 items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              Buka Swagger UI
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href="/api/openapi.json"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[44px] md:min-h-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              Unduh OpenAPI JSON
            </a>
          </div>
        </div>
      </section>

      {/* PostGIS + osm2pgsql + Redis Architecture */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">Optimasi PostGIS & osm2pgsql</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Skrip <code className="font-mono text-slate-800">scripts/osm2pgsql-indonesia.sh</code> menggunakan konfigurasi Lua Flex Output (<code className="font-mono text-slate-800">scripts/indonesia-flex.lua</code>) untuk mengekspor <code className="font-mono text-slate-800">indonesia.osm.pbf</code> ke tabel <code className="font-mono text-slate-800">spatial_features</code> (termasuk garis pantai <code className="font-mono text-slate-800">natural=coastline</code> presisi zoom 0–22) dan graf jalan <code className="font-mono text-slate-800">road_edges</code> untuk perutean <code className="font-mono text-slate-800">pgRouting</code> (<code className="font-mono text-slate-800">pgr_dijkstra</code>).
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
{`# Jalankan impor & optimasi PostGIS + pgRouting
chmod +x scripts/osm2pgsql-indonesia.sh
./scripts/osm2pgsql-indonesia.sh data/indonesia.osm.pbf`}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2.5">
            <Server className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">Deployment Docker Multi-Layanan</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Bundel <code className="font-mono text-slate-800">docker-compose.yml</code> menjalankan kontainer aplikasi Node/Express, database PostGIS 16 + pgRouting, serta Redis 7 dengan kebijakan memori LRU untuk mendukung ribuan pengguna bersamaan.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
{`# Salin env dan jalankan stack produksi
cp .env.example .env
docker compose up -d --build`}
          </pre>
        </div>
      </section>

      {/* Unit Tests & Git Flow */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-5 w-5 text-slate-700" />
            <h2 className="text-base font-bold text-slate-900">Pengujian Unit & Integrasi</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Suite pengujian Vitest + Supertest memverifikasi MVT vector tiles, pencarian spasial, ekspor GeoJSON & Shapefile, proteksi CSRF/RBAC OAuth2, cache Redis/LRU, serta rate limiting sebelum deployment.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
{`npm run lint
npm test
npm run build`}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2.5">
            <GitBranch className="h-5 w-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">Standar Cabang Git Flow</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Pengembangan menggunakan cabang <code className="font-mono text-slate-800">main</code> (produksi), <code className="font-mono text-slate-800">develop</code> (integrasi), <code className="font-mono text-slate-800">feature/*</code>, <code className="font-mono text-slate-800">release/*</code>, dan <code className="font-mono text-slate-800">hotfix/*</code>. Lihat detail lengkap pada <code className="font-mono text-slate-800">docs/GIT_FLOW.md</code>.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
{`git checkout -b feature/postgis-mvt-tiles develop
git commit -m "feat(mvt): optimasi query ST_AsMVT"`}
          </pre>
        </div>
      </section>
    </div>
  );
}
