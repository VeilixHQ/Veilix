GIT_SAFE=(-c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.excludesFile=/dev/null)

afficher_journal() {
  sed 's/^/| /' -- "$1"
}

conclure() {
  local motif="$1" sortie rc
  shift
  sortie="$("$@")"
  rc=$?
  printf '%s\n' "$sortie"
  grep -qE "$motif" <<< "$sortie" && return "$rc"
  echo "Contrôle interrompu, code $rc"
  [ "$rc" -ne 0 ] || rc=1
  return "$rc"
}

reperes_publics() {
  sed -nE \
    -e 's/^.*\(([0-9]+),[0-9]+\): error (TS[0-9]{3,5}):.*$/  ligne \1, \2/p' \
    -e '/Definition for rule/d' \
    -e 's/^ +([0-9]+):[0-9]+ +(error|warning) +Parsing error.*$/  ligne \1, erreur de syntaxe/p' \
    -e 's/^ +([0-9]+):[0-9]+ +(error|warning) .* ((@typescript-eslint|@next\/next|react|react-hooks|jsx-a11y|import)\/[a-z-]+)$/  ligne \1, \3/p' \
    -- "$1" | head -n 40
}

discret() {
  local sortie rc
  sortie="$(mktemp)"
  "$@" > "$sortie" 2>&1
  rc=$?
  cat -- "$sortie" >> "$DETAIL"
  if [ "$rc" -ne 0 ]; then
    echo "Échec, détail non affiché : il peut reprendre du texte écrit par l'agent"
    reperes_publics "$sortie"
    rc=1
  fi
  rm -f -- "$sortie"
  return "$rc"
}

composer_demande() {
  local fichier
  printf '%s' "SEO : améliorations du référencement" > "$1/title"
  {
    echo "Fichiers modifiés :"
    while IFS= read -r -d '' fichier; do
      if [[ "$fichier" =~ ^[][A-Za-z0-9_./()-]+$ ]]; then
        printf -- '- `%s`\n' "$fichier"
      else
        echo "- nom de fichier non affiché"
      fi
    done < <(git "${GIT_SAFE[@]}" diff --cached --no-renames --name-only -z HEAD)
  } > "$1/body"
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
