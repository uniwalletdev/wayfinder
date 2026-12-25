#!/usr/bin/env bash
# Copy every app's environment variables from Railway and Vercel into Azure
# Key Vault, so the GitHub deploy workflows read them from there and nobody
# copies variables by hand. Run in Azure Cloud Shell (Bash):
#
#   bash <(curl -sL "https://raw.githubusercontent.com/uniwalletdev/wayfinder/azure-prep/azure/import-env.sh")
#
# It asks for two tokens (typed input is hidden, and they are not saved):
#   Railway: railway.com → Account Settings → Tokens → Create (no workspace = all of yours)
#   Vercel:  vercel.com → Account Settings → Tokens → Create (scope: Full Account)
# Press Enter to skip either one.
#
# Values never appear on screen. It prints only the Key Vault names it wrote
# and how many variables each holds. Safe to run again: it overwrites.
set -euo pipefail

SUB_ID=$(az account show --query id -o tsv)
SUFFIX=$(echo -n "$SUB_ID" | sha1sum | cut -c1-6)
KV="${KV:-unikv${SUFFIX}}"
az keyvault show -n "$KV" -o none || { echo "Key Vault $KV not found. Run bootstrap.sh first."; exit 1; }

read -r -s -p "Railway token (Enter to skip): " RAILWAY_TOKEN; echo
read -r -s -p "Vercel token (Enter to skip): " VERCEL_TOKEN; echo
export RAILWAY_TOKEN VERCEL_TOKEN KV

python3 - <<'PY'
import json, os, re, shutil, subprocess, sys, tempfile, urllib.request, urllib.error

KV = os.environ["KV"]
# On Windows the CLI is az.cmd, which Python only finds by its full path.
AZ = shutil.which("az.cmd") or shutil.which("az") or "az"
written, missing, problems = [], [], []

def kv_name(*parts):
    s = "-".join(p for p in parts if p)
    s = re.sub(r"[^0-9a-zA-Z-]+", "-", s).strip("-").lower()
    return re.sub(r"-+", "-", s)[:120]

def store(name, value, count):
    with tempfile.NamedTemporaryFile("w", delete=False) as f:
        f.write(value)
        path = f.name
    try:
      try:
        r = subprocess.run([AZ, "keyvault", "secret", "set", "--vault-name", KV, "-n", name,
                            "--file", path, "-o", "none", "--only-show-errors"],
                           capture_output=True, text=True)
        if r.returncode:
            problems.append(f"{name}: {r.stderr.strip()[:200]}")
        else:
            written.append((name, count))
      except Exception as e:
        problems.append(f"{name}: could not run az ({e})")
    finally:
        os.unlink(path)

def dotenv(d):
    lines = []
    for k, v in d.items():
        v = "" if v is None else str(v)
        if "\n" in v or v[:1] in "\"'" or v != v.strip():
            v = '"' + v.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'
        lines.append(f"{k}={v}")
    return "\n".join(lines) + "\n"

def http(url, token, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                 "User-Agent": "uni-azure-import"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())

# ── Railway ──────────────────────────────────────────────────────────────────
rt = os.environ.get("RAILWAY_TOKEN", "").strip()
if rt:
    print("▶ Railway")
    gql = "https://backboard.railway.com/graphql/v2"
    node = "id name environments { edges { node { id name } } } services { edges { node { id name } } }"
    queries = [
        "{ projects { edges { node { %s } } } }" % node,
        "{ me { projects { edges { node { %s } } } } }" % node,
        "{ me { workspaces { projects { edges { node { %s } } } } } }" % node,
        "{ me { workspaces { team { projects { edges { node { %s } } } } } } }" % node,
        "{ me { teams { edges { node { projects { edges { node { %s } } } } } } } }" % node,
    ]
    projects = {}
    def collect(obj):
        if isinstance(obj, dict):
            if "services" in obj and "environments" in obj and "id" in obj:
                projects[obj["id"]] = obj
            for v in obj.values(): collect(v)
        elif isinstance(obj, list):
            for v in obj: collect(v)
    errs = []
    for q in queries:
        try:
            res = http(gql, rt, {"query": q})
            collect(res.get("data"))
            if res.get("errors"): errs.append(res["errors"][0].get("message", "")[:120])
        except urllib.error.HTTPError as e:
            errs.append(f"HTTP {e.code}")
        except Exception as e:
            errs.append(str(e)[:120])
    print(f"  found {len(projects)} Railway project(s)")
    if not projects:
        problems.append("Railway: no projects found (" + "; ".join(sorted(set(errs)))[:300] + "). Check the token has no workspace restriction.")
    vq = "query($p:String!,$e:String!,$s:String){ variables(projectId:$p, environmentId:$e, serviceId:$s) }"
    for p in projects.values():
        envs = [e["node"] for e in p["environments"]["edges"]]
        env = next((e for e in envs if e["name"].lower() == "production"), envs[0] if envs else None)
        if not env: continue
        for s in (e["node"] for e in p["services"]["edges"]):
            try:
                res = http(gql, rt, {"query": vq, "variables": {"p": p["id"], "e": env["id"], "s": s["id"]}})
                vars_ = (res.get("data") or {}).get("variables") or {}
            except Exception as e:
                problems.append(f"Railway {p['name']}/{s['name']}: {str(e)[:120]}"); continue
            if not vars_: continue
            is_pg = "PGHOST" in vars_ or "POSTGRES_DB" in vars_ or "PGUSER" in vars_
            is_redis = "REDISHOST" in vars_ or "REDIS_PASSWORD" in vars_
            proxy = vars_.get("RAILWAY_TCP_PROXY_DOMAIN"), vars_.get("RAILWAY_TCP_PROXY_PORT")
            if (is_pg or is_redis) and not all(proxy):
                # The proxy address only shows in variables after a redeploy, so
                # ask Railway for the service's TCP proxies directly.
                tq = "query($s:String!,$e:String!){ tcpProxies(serviceId:$s, environmentId:$e){ domain proxyPort applicationPort } }"
                try:
                    tres = http(gql, rt, {"query": tq, "variables": {"s": s["id"], "e": env["id"]}})
                    tps = (tres.get("data") or {}).get("tcpProxies") or []
                    want = 5432 if is_pg else 6379
                    tp = next((t for t in tps if t.get("applicationPort") == want), tps[0] if tps else None)
                    if tp: proxy = (tp["domain"], str(tp["proxyPort"]))
                    elif tres.get("errors"): problems.append(f"Railway {p['name']}/{s['name']} proxy lookup: {tres['errors'][0].get('message','')[:120]}")
                except Exception as ex:
                    problems.append(f"Railway {p['name']}/{s['name']} proxy lookup: {str(ex)[:120]}")
            # Older Railway databases have no DATABASE_PUBLIC_URL: build it from
            # the TCP proxy (exists only once TCP Proxy is switched on).
            if is_pg and all(proxy) and "proxy.rlwy.net" not in str(vars_.get("DATABASE_PUBLIC_URL", "")):
                u, pw = vars_.get("PGUSER") or vars_.get("POSTGRES_USER"), vars_.get("PGPASSWORD") or vars_.get("POSTGRES_PASSWORD")
                db = vars_.get("PGDATABASE") or vars_.get("POSTGRES_DB") or "railway"
                if u and pw:
                    from urllib.parse import quote
                    vars_["DATABASE_PUBLIC_URL"] = f"postgresql://{quote(u)}:{quote(pw)}@{proxy[0]}:{proxy[1]}/{db}"
            if is_redis and all(proxy) and "REDIS_PUBLIC_URL" not in vars_:
                pw = vars_.get("REDIS_PASSWORD") or vars_.get("REDISPASSWORD")
                if pw:
                    from urllib.parse import quote
                    vars_["REDIS_PUBLIC_URL"] = f"redis://default:{quote(pw)}@{proxy[0]}:{proxy[1]}"
            if is_pg and "proxy.rlwy.net" not in str(vars_.get("DATABASE_PUBLIC_URL", "")):
                problems.append(f"Railway {p['name']}/{s['name']}: no public address. Switch on TCP Proxy (Settings → Networking)")
                vars_.pop("DATABASE_PUBLIC_URL", None)
            if "DATABASE_PUBLIC_URL" in vars_ and is_pg:
                store(kv_name("src-db", p["name"], s["name"]), vars_["DATABASE_PUBLIC_URL"], 1)
                continue
            if "REDIS_PUBLIC_URL" in vars_ and is_redis:
                store(kv_name("redis", p["name"], s["name"]), vars_["REDIS_PUBLIC_URL"], 1)
                continue
            app = {k: (v.strip() if isinstance(v, str) else v) for k, v in vars_.items() if not k.startswith("RAILWAY_")}
            if app:
                store(kv_name("env-railway", p["name"], s["name"]), dotenv(app), len(app))

# ── Vercel ───────────────────────────────────────────────────────────────────
vt = os.environ.get("VERCEL_TOKEN", "").strip()
if vt:
    print("▶ Vercel")
    api = "https://api.vercel.com"
    scopes = [None]
    try:
        scopes += [t["id"] for t in http(f"{api}/v2/teams?limit=100", vt).get("teams", [])]
    except Exception as e:
        problems.append(f"Vercel teams: {str(e)[:120]}")
    seen = set()
    for team in scopes:
        q = f"&teamId={team}" if team else ""
        try:
            projs = http(f"{api}/v9/projects?limit=100{q}", vt).get("projects", [])
            print(f"  found {len(projs)} Vercel project(s) in {'personal account' if not team else 'team ' + team}")
        except Exception as e:
            problems.append(f"Vercel projects ({team or 'personal'}): {str(e)[:120]}"); continue
        for p in projs:
            if p["id"] in seen: continue
            seen.add(p["id"])
            try:
                envs = http(f"{api}/v10/projects/{p['id']}/env?decrypt=true{q}", vt).get("envs", [])
            except Exception as e:
                problems.append(f"Vercel {p['name']}: {str(e)[:120]}"); continue
            app = {}
            for e in envs:
                if "production" not in (e.get("target") or []) or e.get("gitBranch"): continue
                if e.get("type") == "sensitive":
                    missing.append(f"{p['name']}: {e['key']}"); continue
                val = e.get("value") or ""
                # The list often returns the encrypted form even with decrypt=true
                # ({"v":"v2",…} in base64); ask for each variable on its own.
                if not val or val.startswith("eyJ2Ijoi") or e.get("decrypted") is False:
                    try:
                        one = http(f"{api}/v1/projects/{p['id']}/env/{e['id']}{q.replace('&', '?', 1)}", vt)
                        val = one.get("value") or ""
                    except Exception as ex:
                        problems.append(f"Vercel {p['name']}/{e['key']}: {str(ex)[:100]}"); val = ""
                if not val or val.startswith("eyJ2Ijoi"):
                    missing.append(f"{p['name']}: {e['key']}"); continue
                app[e["key"]] = val.strip()
            if app:
                store(kv_name("env-vercel", p["name"]), dotenv(app), len(app))

print()
print("════════ IMPORTED INTO KEY VAULT %s — copy this list to Claude ════════" % KV)
for name, n in sorted(written):
    print(f"{name}   ({n} variable{'s' if n != 1 else ''})")
if missing:
    print("\nVercel 'Sensitive' variables can't be read back by anyone, so add these by hand later:")
    for m in missing: print("  " + m)
if problems:
    print("\nProblems:")
    for m in problems: print("  " + m)
print("════════════════════════════════════════════════════════════════════════")
print("(Names and counts only. No values were shown.)")
PY
