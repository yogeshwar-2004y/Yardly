package main

import (
	"database/sql"
	"fmt"
	"os/exec"
)

var apiKey = "AIzaSyD-very-secret-key-12345" // Hardcoded secret

func GetUser(db *sql.DB, id string) {
	// SQL Injection
	query := "SELECT * FROM users WHERE id = " + id
	db.Query(query)
}

func RunCommand(input string) {
	// Command Injection
	cmd := exec.Command("sh", "-c", "echo "+input)
	cmd.Run()
}

func main() {
	fmt.Println("Running...")
}