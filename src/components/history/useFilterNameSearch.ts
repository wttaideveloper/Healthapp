import React from "react";

/**
 * The History search box edits the same `filterName` the Filter dialog edits, but after a short
 * pause, so each keystroke does not reload the list.
 *
 * `appliedRef` is the last value this box applied. When `filterName` becomes something else, it
 * was changed elsewhere (the dialog, a filter chip, Clear all) and is copied into the box.
 */
export const useFilterNameSearch = (
  filterName: string,
  setFilterName: (value: string) => void,
  delayMs = 300
) => {
  const [searchInput, setSearchInput] = React.useState(filterName);
  const appliedRef = React.useRef(filterName);

  React.useEffect(() => {
    if (filterName === appliedRef.current) return;
    appliedRef.current = filterName;
    setSearchInput(filterName);
  }, [filterName]);

  React.useEffect(() => {
    if (searchInput === appliedRef.current) return;
    const timer = setTimeout(() => {
      appliedRef.current = searchInput;
      setFilterName(searchInput);
    }, delayMs);
    return () => clearTimeout(timer);
    // setFilterName is a stable setter; only a new box value should restart the pause.
  }, [searchInput]);

  /** Empties the box at once (used together with clearing the stored filters). */
  const resetSearch = React.useCallback(() => {
    appliedRef.current = "";
    setSearchInput("");
  }, []);

  return { searchInput, setSearchInput, resetSearch };
};
