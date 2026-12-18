GIT_SAFE=(-c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.excludesFile=/dev/null)

afficher_journal() {
  sed 's/^/| /' -- "$1"
}

citer_pour_agent() {
  LC_ALL=C tr -d '\000-\010\013-\037\177' | cut -c1-300 | sed 's/^/> /'
}

retour_pour_agent() {
  local lignes
  lignes="$(grep -aE "ERREUR|error|Error|ÉCHEC|Type error|Failed" -- "$1" | head -n 60)"
  if [ -n "$lignes" ]; then
    printf '%s\n' "$lignes" | citer_pour_agent
  else
    tail -n 60 -- "$1" | citer_pour_agent
  fi
}

retirer_fichiers_ignores() {
  GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 git "${GIT_SAFE[@]}" clean -fdXq -- veilix-frontend
}
