import { defineFacet } from "@earendil-works/pi-roam/v1"
import { pageHold } from "@earendil-works/pi-roam/v1/web"
import { useLayoutEffect } from "react"
import styles from "./soft-layers.module.css"

export default defineFacet((_host, self) => pageHold(self, SoftLayers))

function SoftLayers() {
  useLayoutEffect(() => {
    const classes = document.documentElement.classList
    classes.add(styles.enabled)
    return () => classes.remove(styles.enabled)
  }, [])
  return null
}
