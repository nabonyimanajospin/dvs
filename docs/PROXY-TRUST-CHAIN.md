# DDVS Reverse Proxy Trust Chain & Ingress Configuration (Q37)

## 1. Architecture & Trust Boundary

In production deployments, client requests terminate TLS at the Nginx edge proxy before forwarding to internal containers:

```text
[ Client Browser / API Consumer ]
              │
              ▼ HTTPS (port 443)
      [ Nginx Reverse Proxy ]
              │
              │ Sets:
              │  - X-Real-IP: $remote_addr
              │  - X-Forwarded-For: $proxy_add_x_forwarded_for
              │  - X-Forwarded-Proto: $scheme
              │  - Host: $host
              │
              ▼ HTTP (internal docker network)
     [ FastAPI Backend (Uvicorn) ]
        - Trusted proxy list: FORWARDED_ALLOW_IPS
        - Client IP resolution: request.client.host
```

---

## 2. Header Contract & Verification

1. **Client IP Preservation**:
   - `X-Real-IP` contains the immediate downstream client IP.
   - `X-Forwarded-For` appends downstream IPs. FastAPI and rate-limiting middlewares (e.g. `LoginRateLimiter`, `RedisRateLimiter`) resolve the client IP accurately from the first untrusted upstream.

2. **Protocol & Cookie Security**:
   - `X-Forwarded-Proto` indicates `https`. This ensures FastAPI redirects and URL generation construct `https://` URLs, and `Secure` cookie attributes function properly.

3. **Uvicorn Configuration**:
   - When running behind Nginx in Docker, Uvicorn requires `FORWARDED_ALLOW_IPS` to trust proxy headers. In `docker-compose.prod.yml`, this is set via:
     ```yaml
     FORWARDED_ALLOW_IPS: ${FORWARDED_ALLOW_IPS:-${DDVS_NGINX_IP:-172.30.0.10}}
     ```
   - nginx has that fixed address on a private Docker network (`DDVS_NET_SUBNET`, default `172.30.0.0/24`), so the
     backend trusts forwarded headers from nginx only. The old default `*` trusted anyone who could reach the backend
     directly, who could then forge a client address and dodge the per-address rate limits. Change `DDVS_NET_SUBNET`
     and `DDVS_NGINX_IP` together (the address must be inside the range) only if the default clashes with your network.

4. **Nginx Ingress Route Mapping**:
   - `/api/` → `http://backend:8000` (burst=20, rate=10r/s)
   - `/api/v1/auth/` → `http://backend:8000` (burst=5, rate=5r/s)
   - `/health` → `http://backend:8000/health` (no rate limit)
   - `/` → `http://frontend:3000` (Next.js server-side renderer)
