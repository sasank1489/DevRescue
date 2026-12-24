#!/usr/bin/env bash
set -euo pipefail

if [[ $EUID != 0 || $# != 1 ]]; then
  echo "Usage: sudo bash deploy/aws/install-config.sh PUBLIC_IPV4" >&2
  exit 2
fi
ip=$1
/opt/node/bin/node -e 'if (require("node:net").isIP(process.argv[1]) !== 4) process.exit(2)' "$ip"
cd "$(dirname "$0")"
for role in api demo web; do
  user="devrescue-$role"
  if ! id "$user" >/dev/null 2>&1; then
    useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "$user"
  fi
  install -m 0644 "$user.service" /etc/systemd/system/
done
install -m 0644 devrescue.target /etc/systemd/system/
install -d -m 0700 /etc/devrescue
install -d -m 0755 /var/www/devrescue-acme /etc/systemd/journald.conf.d
install -m 0644 journald.conf /etc/systemd/journald.conf.d/60-devrescue.conf

umask 077
write_once() {
  local path=$1
  shift
  if [[ ! -e $path ]]; then
    (set -o noclobber; printf '%s\n' "$@" >"$path")
  fi
}
write_once /etc/devrescue/public.env "DEVRESCUE_PUBLIC_ORIGIN=https://$ip"
write_once /etc/devrescue/api.env \
  "OPERATOR_TOKEN=$(openssl rand -hex 32)" "LOG_LEVEL=warn" \
  "AI_LIVE_ENABLED=false" "AI_DIAGNOSIS_LIVE_APPROVED=false" "AI_LIVE_ROUTES=[]"
write_once /etc/devrescue/demo.env "DEMO_TOKEN=$(openssl rand -hex 32)" "LOG_LEVEL=warn"
write_once /etc/devrescue/judges.nginx "# Add a reviewed IPv4/CIDR allow rule for each authorized visitor."
chmod 0600 /etc/devrescue/*.env /etc/devrescue/judges.nginx
if ! grep -Fxq "DEVRESCUE_PUBLIC_ORIGIN=https://$ip" /etc/devrescue/public.env; then
  echo "Public IP changed. Update public.env and reissue TLS before switching the address." >&2
  exit 1
fi
install -m 0644 http-01.conf /etc/nginx/sites-available/devrescue-http
sed "s/@PUBLIC_IP@/$ip/g" https.conf.template > /etc/nginx/sites-available/devrescue-https
chmod 0644 /etc/nginx/sites-available/devrescue-https
systemctl daemon-reload
echo "Configuration prepared. Use the runbook to enable HTTP-01, issue TLS, and enable services."
