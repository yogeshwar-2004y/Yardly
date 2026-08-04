import java.sql.*;
import java.io.*;

public class Main {
    // Hardcoded password
    private static final String PASSWORD = "Root@123";

    public static void main(String[] args) throws Exception {
        String userInput = args[0];

        // SQL Injection
        Connection conn = DriverManager.getConnection("jdbc:mysql://localhost/db", "root", PASSWORD);
        Statement stmt = conn.createStatement();
        ResultSet rs = stmt.executeQuery("SELECT * FROM users WHERE name = '" + userInput + "'");

        // Command Injection
        Runtime.getRuntime().exec("ls " + userInput);

        // Insecure deserialization risk
        ObjectInputStream ois = new ObjectInputStream(new FileInputStream("data.ser"));
        Object obj = ois.readObject();
    }
}