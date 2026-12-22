#!/bin/bash
set -euo pipefail

ordre="${SSH_ORIGINAL_COMMAND:-}"

case "$ordre" in
	signer) exec sudo -n /usr/local/sbin/veilix-sign-agents ;;
	sante) exec sudo -n /usr/local/sbin/veilix-sante ;;
	"staging etat") exec sudo -n /usr/local/sbin/veilix-staging etat ;;
	"tester site") exec nc -N 127.0.0.1 3001 ;;
	"tester api") exec nc -N 127.0.0.1 8001 ;;
esac

if [[ "$ordre" =~ ^staging\ deployer\ ([0-9a-f]{40})$ ]]; then
	exec sudo -n /usr/local/sbin/veilix-staging deployer-entree <<< "${BASH_REMATCH[1]}"
fi

echo "Ordre refusé. Ordres possibles : signer, sante, staging etat, staging deployer <commit>, tester site, tester api." >&2
exit 1
