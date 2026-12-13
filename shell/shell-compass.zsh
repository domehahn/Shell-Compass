# Shows the folders you can go to as a list while you type `cd `. Load it from ~/.zshrc:
#   source ~/path/to/Shell-Compass/shell/shell-compass.zsh
# Down and Up choose, then Right goes into the chosen folder and Left out of it. Enter goes there.
# With a Git repository chosen, b lists its branches. In Orca, n opens the chosen folder in a new tab. The typed line changes only when you choose.

[[ -o interactive ]] && autoload -Uz is-at-least add-zle-hook-widget && is-at-least 5.3 || return 0
(( ${+_compass_names} )) && return 0

typeset -ga _compass_names=()
typeset -g _compass_seen= _compass_before= _compass_front= _compass_above= _compass_typed= _compass_walked=
typeset -gi _compass_at=0 _compass_branches=0
typeset -ga _compass_folders=()

# Fills _compass_names with the folders that fit the line, and _compass_before with what stays in front.
_compass_find() {
  emulate -L zsh
  setopt extendedglob
  _compass_names=() _compass_at=0 _compass_branches=0 _compass_typed=$BUFFER
  (( CURSOR == $#BUFFER )) || return
  [[ $BUFFER == (#b)([[:space:]]#(cd|chdir|pushd)[[:space:]]##)(*) ]] || return
  local front=$match[1] raw=$match[3]
  # Only a simple path: anything the shell would expand or split is left alone.
  [[ ${raw//\\?/} == *[\\\'\"\$\`\;\|\&\<\>\(\)\{\}\*\?\[\][:space:]]* || $raw == -* ]] && return
  local above= start=$raw
  [[ $raw == */* ]] && above=${raw%/*}/ start=${raw##*/}
  _compass_front=$front _compass_above=$above
  start=${(Q)start}
  [[ $start == (.|..|\~*) ]] && return
  local place=${(Q)above}
  [[ $above == \~/* ]] && place=$HOME/${place#\~/}
  [[ $above == \~* && $place == \~* ]] && return
  local -a first rest
  first=( ${place}(#i)${(b)start}*(N-/:t) )
  [[ -n $start ]] && rest=( ${place}(#i)?*${(b)start}*(N-/:t) )
  # A name may hold line breaks or escape codes; such folders are not offered.
  _compass_names=( ${(u)${(@)first:#*[[:cntrl:]]*}} ${(@)${(@)rest:#*[[:cntrl:]]*}:|first} )
  (( $#_compass_names == 1 )) && [[ $_compass_names[1] == $start ]] && _compass_names=()
  _compass_before=$front$above
}

_compass_show() {
  emulate -L zsh
  local -i rows=$(( LINES > 14 ? 10 : LINES > 6 ? LINES - 4 : 2 )) from=1 i
  (( _compass_at > rows )) && from=$(( _compass_at - rows + 1 ))
  local -a out
  local mark name
  local -i width=$(( COLUMNS > 24 ? COLUMNS - 4 : 20 ))
  for (( i = from; i < from + rows && i <= $#_compass_names; i++ )); do
    mark='  ' name=$_compass_names[i]
    (( i == _compass_at )) && mark='> '
    out+=( "$mark${name[1,width]}" )
  done
  (( $#_compass_names > rows )) && out+=( "  ($_compass_at/$#_compass_names)" )
  zle -M -- "${(pj:\n:)out}"
}

_compass_redraw() {
  if [[ $BUFFER$CURSOR != $_compass_seen ]]; then
    _compass_seen=$BUFFER$CURSOR
    local -i had=$#_compass_names
    _compass_find
    (( had && ! $#_compass_names )) && zle -M ''
  fi
  (( $#_compass_names )) && _compass_show
  return 0
}

_compass_choose() {
  emulate -L zsh
  _compass_at=$1
  if (( _compass_at )); then
    local name=$_compass_names[_compass_at] front=$_compass_before
    # `cd -1` and `cd +1` mean something else.
    if (( _compass_branches )); then
      [[ -n ${_compass_remote[$name]} ]] && front+='--track '
    elif [[ $name == [-+]* && $front == *[[:space:]] ]]; then front+=./; fi
    BUFFER=$front${(q)name}
  else
    BUFFER=$_compass_typed
  fi
  CURSOR=$#BUFFER
  _compass_seen=$BUFFER$CURSOR
}

# Puts a line in place and lists what is in its folder. $2 is a folder to mark in that list.
_compass_walk() {
  emulate -L zsh
  BUFFER=$1 CURSOR=$#1
  _compass_find
  _compass_seen=$BUFFER$CURSOR
  local -i at=${_compass_names[(Ie)$2]}
  if [[ -n $2 ]] && (( at )); then _compass_choose $at
  elif (( ! $#_compass_names )); then zle -M ''; fi
  _compass_walked=$BUFFER
}
# Right and Left walk only after a choice; while typing they move the cursor as always.
_compass_walking() { (( CURSOR == $#BUFFER )) && { (( _compass_at )) || [[ -n $BUFFER && $BUFFER == $_compass_walked ]] } }
_compass_right() {
  (( _compass_branches && _compass_at )) && return
  if ! _compass_walking; then zle ${_compass_keys[$KEYS]:-forward-char}
  elif (( _compass_at )); then _compass_walk $BUFFER/; fi
}
_compass_left() {
  emulate -L zsh
  (( _compass_branches && _compass_at )) && return
  if ! _compass_walking; then zle ${_compass_keys[$KEYS]:-backward-char}; return; fi
  local above=$_compass_above place=${(Q)_compass_above} name
  [[ $above == \~/* ]] && place=$HOME/${place#\~/}
  place=${${place:-.}:A}
  # The top of the disk has nothing above it.
  [[ $place == / ]] && return
  name=${(Q)${above%/}##*/}
  case $name in
    (''|.) above=../ ;;
    (..) above+=../ ;;
    (\~) above=${(q)${place:h}%/}/ ;;
    (*) above=${${above%/}%"${${above%/}##*/}"} ;;
  esac
  _compass_walk $_compass_front$above ${place:t}
}

# Puts the folder a cd line names in REPLY, for `b` and `n`. Fails when there is none.
_compass_place() {
  emulate -L zsh
  setopt extendedglob
  (( CURSOR == $#BUFFER )) || return 1
  [[ $BUFFER == (#b)[[:space:]]#(cd|chdir|pushd)[[:space:]]##(*) ]] || return 1
  local raw=$match[2]
  # After a slash, letters narrow down what is in the folder.
  [[ -z $raw || $raw == (-*|*/) || ${raw//\\?/} == *[\\\'\"\$\`\;\|\&\<\>\(\)\{\}\*\?\[\][:space:]]* ]] && return 1
  REPLY=${(Q)raw}
  [[ $raw == \~/* ]] && REPLY=$HOME/${REPLY#\~/}
  [[ $REPLY == /* ]] || REPLY=$PWD/$REPLY
  [[ -d $REPLY ]]
}
_compass_chosen() { (( _compass_at )) || [[ $BUFFER == $_compass_walked ]] }
# Fails when `b` is just a letter.
_compass_repository() {
  emulate -L zsh
  _compass_place && [[ -e $REPLY/.git ]] || return 1
  # A typed path may go on with a b; a chosen one is complete.
  _compass_chosen && return 0
  local -a longer=( ${REPLY}b*(N-/) )
  (( ! $#longer ))
}
typeset -gA _compass_remote=()
_compass_b() {
  emulate -L zsh
  if (( _compass_branches )); then
    # Back to the folders, as they were.
    BUFFER=$_compass_typed CURSOR=$#_compass_typed
    _compass_branches=0 _compass_at=$_compass_folders[1] _compass_typed=$_compass_folders[2] _compass_before=$_compass_folders[3]
    _compass_names=( "${(@)_compass_folders[4,-1]}" )
    _compass_seen=$BUFFER$CURSOR _compass_walked=$BUFFER
    (( $#_compass_names )) || zle -M ''
    return
  fi
  local REPLY
  if ! _compass_repository; then zle ${_compass_keys[$KEYS]:-self-insert}; return; fi
  local out line name
  if ! out=$(unset GIT_DIR GIT_WORK_TREE; GIT_NO_LAZY_FETCH=1 command git -C $REPLY for-each-ref --sort=-committerdate '--format=%(HEAD)%(refname) %(symref)' refs/heads refs/remotes 2>/dev/null); then
    zle -M 'Git cannot list the branches'
    return
  fi
  local -a found=()
  _compass_remote=()
  for line in ${(f)out}; do
    # `*` or a space, the full name, a space, and for `origin/HEAD` the branch it points at.
    [[ $line == \** || $line != *' ' ]] && continue
    name=${${line# }% }
    if [[ $name == refs/remotes/* ]]; then
      name=${name#refs/remotes/}
      [[ $out == *[\ \*]refs/heads/${(b)name#*/}' '* ]] && continue
      _compass_remote[$name]=1
    else name=${name#refs/heads/}; fi
    [[ $name == (-*|*[[:cntrl:]]*) ]] || found+=( $name )
  done
  _compass_folders=( $_compass_at "$_compass_typed" "$_compass_before" "${(@)_compass_names}" )
  _compass_branches=1 _compass_at=0 _compass_typed=$BUFFER _compass_before="$BUFFER && git switch "
  _compass_names=( $found )
  (( $#found )) || zle -M 'No other branches'
}

_compass_n() {
  emulate -L zsh
  local REPLY
  if (( _compass_branches )) || ! _compass_chosen || ! _compass_place; then zle ${_compass_keys[$KEYS]:-self-insert}; return; fi
  local orca=${commands[orca]:-/Applications/Orca.app/Contents/Resources/bin/orca}
  local -a where
  [[ -n $ORCA_WORKTREE_ID ]] && where=( --worktree id:$ORCA_WORKTREE_ID )
  # The name is only text for the new shell, whatever the folder is called.
  $orca terminal create --json --focus --command "cd '${REPLY//\'/'\''}'" $where </dev/null &>/dev/null || zle -M 'Orca cannot open a tab'
}

# Without a list, the keys do what they did before.
_compass_down() {
  if (( $#_compass_names )); then _compass_choose $(( _compass_at < $#_compass_names ? _compass_at + 1 : 0 ))
  else zle ${_compass_keys[$KEYS]:-down-line-or-history}; fi
}
_compass_up() {
  if (( $#_compass_names && _compass_at )); then _compass_choose $(( _compass_at - 1 ))
  else zle ${_compass_keys[$KEYS]:-up-line-or-history}; fi
}
_compass_reset() { _compass_names=() _compass_seen= _compass_walked= _compass_at=0 _compass_branches=0 }

zle -N _compass_down
zle -N _compass_up
zle -N _compass_right
zle -N _compass_left
zle -N _compass_b
zle -N _compass_n
typeset -gA _compass_keys
() {
  local key old
  for key in $'\e[B' $'\eOB' $'\e[A' $'\eOA' $'\e[C' $'\eOC' $'\e[D' $'\eOD' b n; do
    [[ $key == n && $TERM_PROGRAM != Orca ]] && continue
    old=${${(z)"$(bindkey -- $key)"}[2]}
    [[ $old == undefined-key ]] || _compass_keys[$key]=$old
    case $key in
      (*A) bindkey -- $key _compass_up ;;
      (*B) bindkey -- $key _compass_down ;;
      (*C) bindkey -- $key _compass_right ;;
      (*D) bindkey -- $key _compass_left ;;
      (b) bindkey b _compass_b ;;
      (n) bindkey n _compass_n ;;
    esac
  done
}
# While searching the history, b and n stay letters; any other widget would end the search.
bindkey -M isearch b self-insert
bindkey -M isearch n self-insert
add-zle-hook-widget line-init _compass_reset
add-zle-hook-widget line-pre-redraw _compass_redraw
