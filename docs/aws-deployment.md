# DevRescue on one AWS EC2 instance

This runbook prepares a single-operator judging installation. Use the reviewed cloud commit after its GitHub push is approved. The existing v1.0.0 tag remains the Windows runnable release. No AWS instance has been created and no public HTTPS check has been performed.

Nginx is the only public listener for the application. It sends browser pages to Next.js, REST requests to Express and authenticated WebSocket upgrades to Socket.IO. All three Node.js processes bind to loopback. The synthetic demo service, SQLite, and Docker are never proxied. Source-IP rate and connection limits protect the public ingress. The application has one authenticated operator identity, so its workflow, sandbox and provider limits apply across every operator tab.

Local rehearsal on Ubuntu 24.04.5 x86_64 installed the locked packages, passed 86 tests and built the production app. Nginx served the dashboard over disposable TLS, enforced API authentication, rejected the internal route, carried the authorized WebSocket handshake, and blocked a foreign Origin. Probes briefly returned 502 while Node listeners were starting and then became ready. The disposable Ubuntu application container had no Docker socket. Check the Linux host socket adapter, systemd supervision, Let's Encrypt renewal and external access on the actual instance before distributing its URL.

## Eligibility and cost before launch

1. In **Billing and Cost Management**, verify **Free account plan**, available promotional credits, expiry, and any regional or service restrictions. Keep the account on the Free plan. A budget alert is informational and does not stop usage.
2. In **EC2 → Launch instance**, select **Asia Pacific (Mumbai), ap-south-1**, Canonical **Ubuntu Server 24.04 LTS x86_64**, and review availability and prices in the selected subnet. AWS lists **m7i-flex.large** as Free Tier eligible and M7i-flex as offered in Mumbai. This is the preferred 2 vCPU, 8 GiB alternative if the actual launch screen accepts it on the Free plan. **t3.large is not on AWS's published eligible list**. Leave it unlaunched unless AWS explicitly confirms Free-plan eligibility for this account. If an eligible burstable instance is chosen, set CPU credits to **Standard** before launching.
3. Set one encrypted 30 GiB gp3 root volume with delete on termination, default IOPS/throughput, IMDSv2 required, basic monitoring, and one automatically assigned public IPv4. Use no load balancer, Elastic IP, snapshot, NAT gateway, or standalone database. Keep the subnet’s route to an existing internet gateway. Never approve a plan change or purchase. If the selected instance, AMI, public address or disk is excluded from the promotional credits, stop.
4. Attach a security group allowing SSH on TCP 22 from your current IP only, HTTP on TCP 80 from anywhere for ACME, and HTTPS on TCP 443 from confirmed judge and operator IP ranges. Set those same ranges in Nginx. Do not open ports 3000–3002, the Docker daemon, or SQLite. Observe credit usage and expiry in Billing after launch and daily during the judging window. Stop or terminate before the remaining credit buffer becomes small enough to risk interruption.

See [EC2 Free Tier eligibility](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html), [region availability](https://docs.aws.amazon.com/ec2/latest/instancetypes/ec2-instance-regions.html), [Free account plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html), [EBS pricing](https://aws.amazon.com/ebs/pricing/) and [public IPv4 pricing](https://aws.amazon.com/vpc/pricing/).

### Mumbai credit estimate

USD estimates for continuously running Linux On-Demand instances and a 30-day month. The [AWS regional offer catalog](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) reported $0.10075/hour for m7i-flex.large, $0.0896/hour for t3.large, and $0.0912/GiB-month for gp3 on December 24, 2026. One public IPv4 adds $0.005/hour. Storage adds $2.736/month and remains provisioned while stopped.

| Type | Per day | Seven days | 30 days |
| --- | ---: | ---: | ---: |
| m7i-flex.large, conditional Free-plan choice | $2.63 | $18.40 | $78.88 |
| t3.large, ineligible under published Free-plan list | $2.36 | $16.53 | $70.85 |

These estimates exclude taxes, additional egress, snapshots, and other resources. Confirm actual regional rates, credit applicability, and current balance before launch. Keep the public instance running only for the required judging window.

## Prepare the host

Use an existing SSH key or EC2 Instance Connect where available. Copy the public IPv4 from the EC2 console, and verify the instance's SSH host key against the host console before trusting it.

```bash
ssh -i ~/.ssh/devrescue.pem ubuntu@PUBLIC_IPV4
sudo apt-get update
sudo apt-get install -y ca-certificates curl git nginx openssl sqlite3 rsync

# Install Docker Engine for Ubuntu 24.04 using Docker's signed apt repository.
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl --fail --silent --show-error --location https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
printf '%s\n' 'Types: deb' 'URIs: https://download.docker.com/linux/ubuntu' \
  "Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}" 'Components: stable' \
  "Architectures: $(dpkg --print-architecture)" 'Signed-By: /etc/apt/keyrings/docker.asc' |
  sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin
sudo systemctl enable --now docker
sudo docker --host unix:///var/run/docker.sock version

# Pinned project toolchain for x86_64. Check the published SHA-256 before installation.
node_dir=$(mktemp -d)
(
  cd "$node_dir"
  file=node-v24.19.0-linux-x64.tar.xz
  base=https://nodejs.org/dist/v24.19.0
  curl -fsSLO "$base/$file"
  curl -fsSLO "$base/SHASUMS256.txt"
  awk -v name="$file" '$2 == name {print}' SHASUMS256.txt | sha256sum --strict --check
  sudo install -d -m 0755 /opt/node
  sudo tar -xJf "$file" -C /opt/node --strip-components=1
)
rm -f "$node_dir/node-v24.19.0-linux-x64.tar.xz" "$node_dir/SHASUMS256.txt"
rmdir "$node_dir"
export PATH="/opt/node/bin:$PATH"
node --version
if [ "$(npm --version)" != 11.17.0 ]; then
  sudo env "PATH=$PATH" /opt/node/bin/npm install --global --ignore-scripts npm@11.17.0
fi
npm --version
```

The npm install only updates the pinned Node toolchain when required. Do not grant the SSH, web or demo users Docker-group membership. See [Docker’s Ubuntu installation guide](https://docs.docker.com/engine/install/ubuntu/) and [Node’s signed release files](https://nodejs.org/dist/v24.19.0/).

## Build from GitHub and initialize

```bash
git clone https://github.com/sasank1489/DevRescue.git "$HOME/devrescue-src"
cd "$HOME/devrescue-src"
REV=APPROVED_FULL_CLOUD_COMMIT_SHA
git fetch --prune origin
git checkout --detach "$REV"
test "$(git rev-parse HEAD)" = "$REV"

npm ci --ignore-scripts
export NEXT_TELEMETRY_DISABLED=1 RAYON_NUM_THREADS=1 NODE_OPTIONS=--max-old-space-size=768
npm test
npm audit --omit=dev --audit-level=high
npm run build
sudo bash deploy/aws/prepare-image.sh
```

Record the printed `sha256:...` image ID, scan that exact image and review current findings before going public. Block critical findings and assess relevant high findings. The image uses the existing pinned Node base and signature-checked Alpine packages. Input preparation requires network access. Image installation and runtime validation are offline.

```bash
IMAGE_ID=$(sudo docker --host unix:///var/run/docker.sock image inspect --format '{{.Id}}' devrescue-validation:local)
TRIVY_DIR=$(mktemp -d)
(
  set -e
  cd "$TRIVY_DIR"
  curl --fail --silent --show-error --location --max-time 150 --output trivy.tar.gz \
    https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz
  printf '%s\n' 'c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6  trivy.tar.gz' | sha256sum --check
  tar -xzf trivy.tar.gz trivy
  sudo docker --host unix:///var/run/docker.sock image save --output validation.tar "$IMAGE_ID"
  sudo chown "$(id -u):$(id -g)" validation.tar
  ./trivy image --input validation.tar --scanners vuln --parallel 1 --timeout 5m \
    --severity CRITICAL,HIGH --exit-code 1
)
```

Review and remove the temporary scanner archive after the check. The scanner fetches its vulnerability database before analysis and consumes no additional AWS infrastructure.

```bash
PUBLIC_IP=EC2_PUBLIC_IPV4
sudo install -d -m 0755 /opt/devrescue/releases
sudo mkdir -m 0755 "/opt/devrescue/releases/$REV"
sudo rsync -a --chown=root:root \
  --exclude='/.git/' --exclude='/.env*' --exclude='/submission/' \
  --exclude='/codex-evidence/' --exclude='/.devrescue-local/' --exclude='/test-results/' \
  "$HOME/devrescue-src/" "/opt/devrescue/releases/$REV/"
sudo ln -s "/opt/devrescue/releases/$REV" /opt/devrescue/current
sudo bash "/opt/devrescue/current/deploy/aws/install-config.sh" "$PUBLIC_IP"
sudoedit /etc/devrescue/api.env
# Add DEVRESCUE_SANDBOX_IMAGE_ID=sha256:... using the inspected ID.
sudoedit /etc/devrescue/judges.nginx
# Add only approved addresses, one Nginx directive per line, e.g. allow 192.0.2.10/32;
sudo systemctl restart systemd-journald
sudo systemctl enable --now devrescue.target
curl --fail http://127.0.0.1:3001/api/v1/health/ready
sudo ss -lnt
```

Private environment files are owned by root and mode 0600. systemd exposes provider keys and the operator token only to the API. The demo receives its own token and no provider keys. The dashboard receives only public configuration. To give judges access, add only their known networks, then give the designated judge operator the generated token over a private channel. Other viewers can attend a guided demo. The app has one operator identity and shares incident state across authorized tabs. Rotate the operator token after judging. Keep the allowlist, Nginx per-IP and global limits, app token, and gateway quota gates in place.

For live operation, enter keys manually with `sudoedit /etc/devrescue/api.env`. Follow [Live AI verification](live-ai-verification.md) and refresh dates and account limits before activating. Start keyless, enable only successful and currently verified routes, keep OpenRouter disabled pending successful verification, and enable `AI_DIAGNOSIS_LIVE_APPROVED=true` only for the intended judging window. Restart the API after changes. The gateway shares its bounded quota ledger across clients and permits at most two attempts per diagnosis. Live calls stay within eligible live routes. Fixture mode remains explicitly selectable.

## Obtain trusted HTTPS without a purchased domain

Use Let’s Encrypt’s public IPv4 certificate. These short-lived certificates require automated renewal and the same reachable public IP. An EC2 stop/start can change the auto-assigned address. Do not distribute the URL until issuance, TLS verification and external access succeed. Ubuntu's repository Certbot may be too old. Use the upstream supported Certbot snap with IP + webroot support (5.4 or later).

```bash
# On a fresh dedicated host only, unlink the packaged default if it is a symlink.
if [ -L /etc/nginx/sites-enabled/default ]; then sudo unlink /etc/nginx/sites-enabled/default; fi
sudo ln -sfn /etc/nginx/sites-available/devrescue-http /etc/nginx/sites-enabled/devrescue-http
sudo nginx -t && sudo systemctl reload nginx
sudo snap install --classic certbot
sudo /snap/bin/certbot --version
read -r -p 'ACME contact email: ' ACME_EMAIL
sudo /snap/bin/certbot certonly --non-interactive --agree-tos --email "$ACME_EMAIL" \
  --webroot --webroot-path /var/www/devrescue-acme --preferred-profile shortlived \
  --ip-address "$PUBLIC_IP" --cert-name devrescue-ip
sudo ln -sfn /etc/nginx/sites-available/devrescue-https /etc/nginx/sites-enabled/devrescue-https
sudo nginx -t && sudo systemctl reload nginx
sudo install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
printf '%s\n' '#!/bin/sh' '/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx' |
  sudo tee /etc/letsencrypt/renewal-hooks/deploy/devrescue-nginx >/dev/null
sudo chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/devrescue-nginx
sudo /snap/bin/certbot renew --dry-run
systemctl list-timers --all | grep certbot
```

Verify renewal and reload before relying on the judging URL. From an allowed external network, `curl -f "https://$PUBLIC_IP/api/v1/health/ready"` must succeed without suppressing certificate verification. Confirm the dashboard loads at `https://PUBLIC_IPV4`. Verify the authenticated Socket.IO WebSocket reaches `sync.ready`, a foreign Origin is rejected, and `/internal/v1/runtime` is unavailable. Then run a single keyless SCN-02 through a real sandbox and approve the reviewed candidate. Retest from an IP outside the allowlist, where the connection should be rejected by the security group or the request denied by Nginx. Only opt in to live diagnosis after these gates. See the [Certbot IP certificate instructions](https://letsencrypt.org/2026/03/11/shorter-certs-certbot).

## Operate, update and roll back

- Inspect `systemctl status devrescue-{api,demo,web}` and `sudo journalctl -u devrescue-api -n 60 --no-pager`. The API reconciles persisted sandbox operations at startup. Docker remains a privileged trust boundary. Review any owned orphan identified by reconciliation before manually removing it. Never run a global prune on a shared host.
- Only the API has access to the Docker Unix socket. Membership in the rootful Docker group effectively confers host-level control, including when the systemd unit has filesystem hardening. Operate this isolated instance only with trusted code and the restricted operator ingress. The synthetic target, dashboard and validation containers have no socket access.
- Back up SQLite with its online backup operation. Use a private off-instance copy before termination. Snapshots and object storage may consume credits.

```bash
sudo install -d -m 0700 /var/backups/devrescue
BACKUP="/var/backups/devrescue/$(date -u +%Y%m%dT%H%M%SZ).sqlite"
sudo sh -c 'umask 077; sqlite3 /var/lib/devrescue/devrescue.sqlite ".backup $1"' sh "$BACKUP"
sudo sqlite3 "$BACKUP" 'PRAGMA quick_check;'
```

For updates, build a new reviewed SHA in the checkout, scan the corresponding image, and copy it to a new root-owned release directory with the same install exclusions. Back up SQLite, record the previous release path and validated image ID, then switch the link while all DevRescue services stop.

```bash
PREVIOUS=$(readlink -f /opt/devrescue/current)
sudo systemctl stop devrescue.target
sudo ln -sfn "/opt/devrescue/releases/$REV" /opt/devrescue/current
sudoedit /etc/devrescue/api.env
# Set the reviewed new DEVRESCUE_SANDBOX_IMAGE_ID before start.
sudo systemctl start devrescue.target
curl --fail http://127.0.0.1:3001/api/v1/health/ready
```

If an update fails, stop the target, relink to `$PREVIOUS`, and restore its validated image ID. If the update changed SQLite schema or data incompatibly, restore the verified pre-update backup while all processes remain stopped. Preserve current main/WAL/SHM files as a private incident copy first.

```bash
sudo systemctl stop devrescue.target
sudo ln -sfn "$PREVIOUS" /opt/devrescue/current
sudoedit /etc/devrescue/api.env
sudo sh -c '
  set -eu
  umask 077
  room=$(mktemp -d /var/backups/devrescue/before-restore.XXXXXX)
  for file in /var/lib/devrescue/devrescue.sqlite /var/lib/devrescue/devrescue.sqlite-wal /var/lib/devrescue/devrescue.sqlite-shm; do
    [ ! -f "$file" ] || cp -p -- "$file" "$room/"
  done
  install -o devrescue-api -g devrescue-api -m 0600 "$1" /var/lib/devrescue/restored.sqlite
  rm -f /var/lib/devrescue/devrescue.sqlite-wal /var/lib/devrescue/devrescue.sqlite-shm
  mv /var/lib/devrescue/restored.sqlite /var/lib/devrescue/devrescue.sqlite
' bash "$BACKUP"
sudo systemctl start devrescue.target
```

For temporary downtime, stop DevRescue and then **Stop instance** in EC2. The provisioned disk continues consuming credits. For final cleanup, copy the private backup, disable the application, terminate the instance, and verify the root volume was deleted. Review **Volumes**, **Snapshots**, **Elastic IPs**, and **Billing** for leftovers. Remove only resources created specifically for this deployment.
